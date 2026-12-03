// Optional AI-assisted callback workflow (Vapi). Default: disabled — Trent's team follows up.
//
// Flow: lead saved -> (if enabled + consented) AiCallJob scheduled for an eligible time inside the
// selected callback window and allowed calling hours -> worker rechecks everything -> creates the
// call with minimal variables -> webhook records status and scheduling outcome.
//
// The assistant's scope is to confirm a callback time or connect the person to the agency.

import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma, isUniqueViolation } from "./db";
import { getAgencyConfig, getCallbackWindows } from "./config";
import { isWithinHours, nextEligibleStart, parseWeeklyHours } from "./hours";
import { PRODUCT_LABELS, type ProductCode } from "./products";
import { log, safeErrorMessage } from "./log";
import {
  aiCallingAvailable,
  callingHoursSpec,
  createVapiCall,
  findVapiCallForJob,
  getConsentCopy,
  getVapiConfig,
  VapiError,
} from "./vapi";

const LOCK_MS = 2 * 60 * 1000;
const RECONCILE_INTERVAL_MS = 60 * 1000;
const RECONCILE_GRACE_MS = 3 * 60 * 1000;
const RECONCILE_GIVE_UP_MS = 30 * 60 * 1000;
const MAX_DIAL_ATTEMPTS = 2;
const TERMINAL: string[] = ["COMPLETED", "FAILED", "SKIPPED", "CANCELLED", "LEFT_FOR_AGENT"];

/** Leads from aggregate baselines (e.g. GiveawayPad) must never be autodialed. */
export function isGiveawaySource(source: string): boolean {
  return /giveaway/i.test(source);
}

/** Earliest allowed time within both the selected callback window and the calling hours. */
export function computeCallTime(callbackWindow: string, now: Date): Date | null {
  const agency = getAgencyConfig();
  const window = getCallbackWindows().find((w) => w.code === callbackWindow);
  const hours = parseWeeklyHours(callingHoursSpec());
  return nextEligibleStart(now, agency.timeZone, hours, window?.interval ?? null);
}

/** Called inside the lead-creation transaction. Records consent and schedules the call when allowed. */
export async function recordConsentAndSchedule(
  tx: Prisma.TransactionClient,
  lead: { id: string; phoneE164: string; source: string; callbackWindow: string },
  consent: { accepted: boolean; version: string | null | undefined; ipHash: string | null },
  now: Date
): Promise<void> {
  if (!consent.accepted || !aiCallingAvailable()) return;
  const copy = getConsentCopy();
  // Only record consent for the exact approved copy the visitor saw.
  if (!copy || consent.version !== copy.version) return;
  await tx.callConsent.create({
    data: {
      leadId: lead.id,
      consentText: copy.text,
      consentVersion: copy.version,
      phoneE164: lead.phoneE164,
      grantedAt: now,
      ipHash: consent.ipHash,
    },
  });
  if (isGiveawaySource(lead.source)) return;
  const suppressed = await tx.phoneSuppression.findUnique({ where: { phoneE164: lead.phoneE164 } });
  if (suppressed) return;
  const when = computeCallTime(lead.callbackWindow, now);
  await tx.aiCallJob.create({
    data: when
      ? { leadId: lead.id, status: "SCHEDULED", scheduledFor: when }
      : { leadId: lead.id, status: "LEFT_FOR_AGENT", skipReason: "no_eligible_time_in_window" },
  });
}

async function claim(jobId: string, from: Prisma.AiCallJobWhereInput, now: Date, data: Prisma.AiCallJobUpdateManyMutationInput) {
  const res = await prisma.aiCallJob.updateMany({
    where: { id: jobId, ...from, OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
    data: { ...data, lockedUntil: new Date(now.getTime() + LOCK_MS) },
  });
  return res.count === 1;
}

async function finish(jobId: string, data: Prisma.AiCallJobUpdateInput) {
  await prisma.aiCallJob.update({ where: { id: jobId }, data: { ...data, lockedUntil: null } });
}

type PrecheckResult = { ok: true } | { ok: false; status: "SKIPPED" | "LEFT_FOR_AGENT" | "SCHEDULED"; reason: string; at?: Date };

/** Rechecks every safety condition immediately before dialing. */
export async function precheckCall(jobId: string, now: Date): Promise<PrecheckResult> {
  if (!aiCallingAvailable()) return { ok: false, status: "SKIPPED", reason: "feature_disabled" };
  const job = await prisma.aiCallJob.findUniqueOrThrow({
    where: { id: jobId },
    include: { lead: { include: { consent: true } } },
  });
  const { lead } = job;
  const consent = lead.consent;
  if (!consent || consent.revokedAt) return { ok: false, status: "SKIPPED", reason: "no_active_consent" };
  if (consent.phoneE164 !== lead.phoneE164) return { ok: false, status: "SKIPPED", reason: "phone_mismatch" };
  if (isGiveawaySource(lead.source)) return { ok: false, status: "SKIPPED", reason: "giveaway_source" };
  const suppressed = await prisma.phoneSuppression.findUnique({ where: { phoneE164: lead.phoneE164 } });
  if (suppressed) return { ok: false, status: "SKIPPED", reason: "suppressed" };
  if (lead.status !== "NEW" || lead.firstContactAt) {
    return { ok: false, status: "SKIPPED", reason: "staff_already_engaged" };
  }
  const agency = getAgencyConfig();
  const hours = parseWeeklyHours(callingHoursSpec());
  const window = getCallbackWindows().find((w) => w.code === lead.callbackWindow);
  const inHours = isWithinHours(hours, now, agency.timeZone);
  const inWindow = !window?.interval || isWithinHours(windowAsWeek(window.interval), now, agency.timeZone);
  if (!inHours || !inWindow) {
    const next = computeCallTime(lead.callbackWindow, now);
    return next
      ? { ok: false, status: "SCHEDULED", reason: "outside_hours_rescheduled", at: next }
      : { ok: false, status: "LEFT_FOR_AGENT", reason: "no_eligible_time_in_window" };
  }
  return { ok: true };
}

function windowAsWeek(interval: [number, number]) {
  return [0, 1, 2, 3, 4, 5, 6].map(() => [interval]) as ReturnType<typeof parseWeeklyHours>;
}

function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0]?.slice(0, 40) ?? "";
}

export async function dialScheduledJob(jobId: string, now = new Date()): Promise<string> {
  if (!(await claim(jobId, { status: "SCHEDULED", scheduledFor: { lte: now } }, now, {}))) return "skipped";

  const check = await precheckCall(jobId, now);
  if (!check.ok) {
    await finish(jobId, {
      status: check.status,
      scheduledFor: check.at ?? undefined,
      skipReason: check.status === "SCHEDULED" ? null : check.reason,
    });
    log.info("ai_call.precheck_blocked", { jobId, reason: check.reason });
    return check.status.toLowerCase();
  }

  const cfg = getVapiConfig()!;
  const job = await prisma.aiCallJob.update({
    where: { id: jobId },
    data: { status: "DIALING", attempts: { increment: 1 }, dialStartedAt: now },
    include: { lead: true },
  });
  const agency = getAgencyConfig();
  const windowLabel = getCallbackWindows().find((w) => w.code === job.lead.callbackWindow)?.label ?? "";
  try {
    const call = await createVapiCall(cfg, {
      aiCallJobId: job.id,
      leadId: job.leadId,
      customerNumber: job.lead.phoneE164,
      // Minimal variables only — no email, ZIP, or other form answers.
      variables: {
        firstName: firstName(job.lead.fullName),
        agencyName: agency.name,
        productLabel: PRODUCT_LABELS[job.lead.product as ProductCode],
        callbackWindow: windowLabel,
        agencyPhone: agency.phoneDisplay ?? "",
      },
    });
    await finish(job.id, { status: "CALL_CREATED", vapiCallId: call.id, providerStatus: call.status ?? "queued" });
    log.info("ai_call.created", { jobId: job.id, leadId: job.leadId });
    return "created";
  } catch (err) {
    const message = safeErrorMessage(err);
    if (err instanceof VapiError && err.kind === "definitive") {
      await finish(job.id, { status: "FAILED", lastError: message });
      log.warn("ai_call.rejected", { jobId: job.id, error: message });
      return "failed";
    }
    // The provider may have accepted the call. Never redial until reconciliation says it didn't.
    await finish(job.id, {
      status: "RECONCILING",
      lastError: message,
      nextCheckAt: new Date(now.getTime() + RECONCILE_INTERVAL_MS),
    });
    log.warn("ai_call.ambiguous", { jobId: job.id, error: message });
    return "reconciling";
  }
}

export async function reconcileJob(jobId: string, now = new Date()): Promise<string> {
  if (!(await claim(jobId, { status: "RECONCILING", nextCheckAt: { lte: now } }, now, {}))) return "skipped";
  const job = await prisma.aiCallJob.findUniqueOrThrow({ where: { id: jobId } });
  const cfg = getVapiConfig();
  const started = job.dialStartedAt ?? job.updatedAt;
  const age = now.getTime() - started.getTime();

  if (!cfg) {
    await finish(job.id, { status: "LEFT_FOR_AGENT", skipReason: "feature_disabled_during_reconcile" });
    return "left_for_agent";
  }
  try {
    const found = await findVapiCallForJob(cfg, job.id, started);
    if (found) {
      await finish(job.id, { status: "CALL_CREATED", vapiCallId: found.id, providerStatus: found.status ?? null, lastError: null });
      log.info("ai_call.reconciled_found", { jobId: job.id });
      return "found";
    }
    if (age < RECONCILE_GRACE_MS) {
      await finish(job.id, { nextCheckAt: new Date(now.getTime() + RECONCILE_INTERVAL_MS) });
      return "waiting";
    }
    if (job.attempts < MAX_DIAL_ATTEMPTS) {
      // Confirmed no call exists: safe to retry (precheck runs again before dialing).
      await finish(job.id, { status: "SCHEDULED", scheduledFor: now });
      log.info("ai_call.reconciled_absent_retry", { jobId: job.id });
      return "retry";
    }
    await finish(job.id, { status: "FAILED", lastError: "Call could not be confirmed after retries" });
    return "failed";
  } catch (err) {
    if (age > RECONCILE_GIVE_UP_MS) {
      await finish(job.id, { status: "LEFT_FOR_AGENT", skipReason: "reconcile_unavailable", lastError: safeErrorMessage(err) });
      return "left_for_agent";
    }
    await finish(job.id, { nextCheckAt: new Date(now.getTime() + RECONCILE_INTERVAL_MS), lastError: safeErrorMessage(err) });
    return "waiting";
  }
}

export async function processDueAiCalls(now = new Date()): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  const bump = (k: string) => (counts[k] = (counts[k] ?? 0) + 1);
  const reconciling = await prisma.aiCallJob.findMany({
    where: { status: "RECONCILING", nextCheckAt: { lte: now } },
    take: 20,
    select: { id: true },
  });
  for (const { id } of reconciling) bump(`reconcile_${await reconcileJob(id, now)}`);
  const due = await prisma.aiCallJob.findMany({
    where: { status: "SCHEDULED", scheduledFor: { lte: now } },
    orderBy: { scheduledFor: "asc" },
    take: 10,
    select: { id: true },
  });
  for (const { id } of due) bump(`dial_${await dialScheduledJob(id, now)}`);
  return counts;
}

/** Cancels pending AI calls and blocks future ones for this number. */
export async function revokeAiCallConsent(leadId: string, reason: string, staffUserId: string | null) {
  const lead = await prisma.lead.findUniqueOrThrow({ where: { id: leadId }, select: { phoneE164: true } });
  const now = new Date();
  await prisma.$transaction([
    prisma.callConsent.updateMany({ where: { phoneE164: lead.phoneE164, revokedAt: null }, data: { revokedAt: now, revokedReason: reason } }),
    prisma.phoneSuppression.upsert({
      where: { phoneE164: lead.phoneE164 },
      create: { phoneE164: lead.phoneE164, reason, createdById: staffUserId },
      update: {},
    }),
    prisma.aiCallJob.updateMany({
      where: { lead: { phoneE164: lead.phoneE164 }, status: { in: ["SCHEDULED", "RECONCILING"] } },
      data: { status: "CANCELLED", skipReason: reason },
    }),
    prisma.leadEvent.create({ data: { leadId, type: "CONSENT_REVOKED", detail: reason.slice(0, 255), staffUserId } }),
  ]);
}

// ---- Webhook processing ----

const OUTCOMES = new Set([
  "callback_confirmed",
  "transferred_to_agency",
  "declined",
  "not_reached",
  "voicemail",
  "opted_out",
]);

export interface VapiWebhookMessage {
  type?: string;
  status?: string;
  endedReason?: string;
  timestamp?: number | string;
  call?: { id?: string; metadata?: Record<string, unknown> };
  analysis?: { structuredData?: Record<string, unknown> };
}

export function webhookDedupeKey(m: VapiWebhookMessage): string {
  const raw = [m.type, m.call?.id, m.status, m.endedReason, m.timestamp].map((v) => String(v ?? "")).join("|");
  return createHash("sha256").update(raw).digest("hex");
}

/** Processes one webhook message idempotently. Transcripts, recordings, and summaries are ignored. */
export async function handleVapiWebhook(m: VapiWebhookMessage): Promise<"duplicate" | "ignored" | "processed" | "unknown_call"> {
  const callId = m.call?.id;
  const type = m.type ?? "unknown";
  if (!callId || !["status-update", "end-of-call-report"].includes(type)) return "ignored";

  const dedupeKey = webhookDedupeKey(m);
  try {
    await prisma.webhookEvent.create({ data: { provider: "vapi", dedupeKey, type: type.slice(0, 64) } });
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    // Already seen. Only skip if it finished processing; otherwise a retry completes it (updates are idempotent).
    const seen = await prisma.webhookEvent.findUnique({ where: { dedupeKey } });
    if (seen?.processedAt) return "duplicate";
  }

  let job = await prisma.aiCallJob.findUnique({ where: { vapiCallId: callId } });
  if (!job) {
    // Webhook can arrive before an ambiguous create was reconciled; match by our metadata.
    const metaJobId = m.call?.metadata?.aiCallJobId;
    if (typeof metaJobId === "string") {
      job = await prisma.aiCallJob.findUnique({ where: { id: metaJobId } });
      if (job && !job.vapiCallId) {
        job = await prisma.aiCallJob.update({ where: { id: job.id }, data: { vapiCallId: callId } });
      }
    }
  }
  if (!job) {
    log.warn("ai_call.webhook_unknown_call", { type });
    return "unknown_call";
  }

  if (type === "status-update") {
    const status = (m.status ?? "").slice(0, 40);
    const data: Prisma.AiCallJobUpdateInput = { providerStatus: status };
    if (!TERMINAL.includes(job.status)) {
      if (["ringing", "in-progress", "forwarding"].includes(status)) data.status = "IN_PROGRESS";
      if (status === "ended") {
        data.status = "COMPLETED";
        data.endedAt = new Date();
      }
    }
    await prisma.aiCallJob.update({ where: { id: job.id }, data });
  } else {
    const sd = m.analysis?.structuredData ?? {};
    const outcomeRaw = typeof sd.outcome === "string" ? sd.outcome.toLowerCase() : null;
    const outcome = outcomeRaw && OUTCOMES.has(outcomeRaw) ? outcomeRaw : null;
    const callbackText = typeof sd.callbackTime === "string" ? sd.callbackTime.slice(0, 200) : null;
    const failed = /error|failed/i.test(m.endedReason ?? "");
    await prisma.aiCallJob.update({
      where: { id: job.id },
      data: {
        status: failed && !outcome ? "FAILED" : "COMPLETED",
        endedReason: m.endedReason?.slice(0, 120) ?? null,
        endedAt: new Date(),
        outcome,
        confirmedCallbackText: callbackText,
        lockedUntil: null,
      },
    });
    const detail = outcome
      ? `AI assistant: ${outcome.replace(/_/g, " ")}${callbackText ? ` — ${callbackText}` : ""}`
      : `AI assistant call ended (${(m.endedReason ?? "unknown").slice(0, 80)})`;
    await prisma.leadEvent.create({ data: { leadId: job.leadId, type: "AI_CALL", detail: detail.slice(0, 255) } });
    if (outcome === "opted_out") await revokeAiCallConsent(job.leadId, "opted_out_on_ai_call", null);
  }
  await prisma.webhookEvent.update({ where: { dedupeKey }, data: { processedAt: new Date() } });
  return "processed";
}
