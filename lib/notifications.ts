// Retryable staff notifications. A job row is written in the same transaction as the lead,
// so a provider outage never loses a lead; the job is retried with backoff until it succeeds
// or is marked DEAD (visible on the dashboard).
//
// Email bodies contain no personal information — only the product, callback window, source,
// and a link to the sign-in–protected dashboard.

import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { callbackWindowLabel, getAppUrl, getAgencyConfig } from "./config";
import { PRODUCT_LABELS, type ProductCode } from "./products";
import { log, safeErrorMessage } from "./log";

export const NEW_LEAD_KIND = "new_lead_staff";
const LOCK_MS = 2 * 60 * 1000;

export interface StaffAlert {
  jobId: string;
  leadId: string;
  subject: string;
  text: string;
  html: string;
}

export interface SendResult {
  provider: string;
  messageId?: string;
}

export type AlertSender = (alert: StaffAlert) => Promise<SendResult>;

export function enqueueNewLeadNotification(tx: Prisma.TransactionClient, leadId: string) {
  return tx.notificationJob.create({
    data: { leadId, kind: NEW_LEAD_KIND, maxAttempts: Number(process.env.NOTIFY_MAX_ATTEMPTS ?? 8) },
  });
}

/** Exponential backoff: 1, 2, 4, 8, 16, 32, 60, 60… minutes. */
export function backoffMs(attempt: number): number {
  return Math.min(60, 2 ** Math.max(0, attempt - 1)) * 60 * 1000;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function buildStaffAlert(
  jobId: string,
  lead: { id: string; product: ProductCode; alsoLifeInterest: boolean; callbackWindow: string; source: string; createdAt: Date }
): StaffAlert {
  const agency = getAgencyConfig();
  const link = `${getAppUrl()}/dashboard/leads/${lead.id}`;
  const product = PRODUCT_LABELS[lead.product] + (lead.alsoLifeInterest ? " + life interest" : "");
  const when = lead.createdAt.toLocaleString("en-US", {
    timeZone: agency.timeZone,
    dateStyle: "medium",
    timeStyle: "short",
  });
  const windowLabel = callbackWindowLabel(lead.callbackWindow);
  const subject = `New quote request: ${product}`;
  const lines = [
    `A new quote request was submitted at ${when} (Mountain Time).`,
    ``,
    `Coverage: ${product}`,
    `Requested callback: ${windowLabel}`,
    `Source: ${lead.source}`,
    ``,
    `Open the lead (sign-in required): ${link}`,
    ``,
    `The callback window is the customer's preference, not a confirmed appointment.`,
  ];
  const html = `<p>A new quote request was submitted at ${escapeHtml(when)} (Mountain Time).</p>
<ul><li><strong>Coverage:</strong> ${escapeHtml(product)}</li><li><strong>Requested callback:</strong> ${escapeHtml(windowLabel)}</li><li><strong>Source:</strong> ${escapeHtml(lead.source)}</li></ul>
<p><a href="${escapeHtml(link)}">Open the lead in the dashboard</a> (sign-in required).</p>
<p style="color:#555">The callback window is the customer's preference, not a confirmed appointment.</p>`;
  return { jobId, leadId: lead.id, subject, text: lines.join("\n"), html };
}

// ---- Providers ----

async function sendViaConsole(alert: StaffAlert): Promise<SendResult> {
  // Development mode: never contacts an external service. Logs only non-identifying fields.
  log.info("notification.console", { jobId: alert.jobId, leadId: alert.leadId, subject: alert.subject });
  return { provider: "console", messageId: `console-${alert.jobId}` };
}

async function sendViaResend(alert: StaffAlert): Promise<SendResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.NOTIFY_FROM_EMAIL;
  const to = (process.env.NOTIFY_TO_EMAILS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!apiKey || !from || to.length === 0) {
    throw new Error("Resend is not configured (RESEND_API_KEY, NOTIFY_FROM_EMAIL, NOTIFY_TO_EMAILS)");
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      // Same job => same key, so a retry after an ambiguous failure doesn't send a duplicate email.
      "Idempotency-Key": `lead-alert-${alert.jobId}`,
    },
    body: JSON.stringify({ from, to, subject: alert.subject, text: alert.text, html: alert.html }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Resend responded ${res.status}`);
  const body = (await res.json().catch(() => ({}))) as { id?: string };
  return { provider: "resend", messageId: body.id };
}

export function configuredSender(): AlertSender {
  const provider = (process.env.NOTIFY_PROVIDER ?? "console").toLowerCase();
  if (provider === "resend") return sendViaResend;
  if (provider === "console") {
    if (process.env.NODE_ENV === "production") {
      log.warn("notification.console_in_production", { hint: "Set NOTIFY_PROVIDER=resend" });
    }
    return sendViaConsole;
  }
  return async () => {
    throw new Error(`Unknown NOTIFY_PROVIDER "${provider}"`);
  };
}

// ---- Processing ----

/** Atomically claims a due job. Returns false if another worker holds it or it isn't due. */
async function claimJob(jobId: string, now: Date): Promise<boolean> {
  const claimed = await prisma.notificationJob.updateMany({
    where: {
      id: jobId,
      status: { in: ["PENDING", "FAILED", "PROCESSING"] },
      nextAttemptAt: { lte: now },
      OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
    },
    data: { status: "PROCESSING", lockedUntil: new Date(now.getTime() + LOCK_MS), attempts: { increment: 1 } },
  });
  return claimed.count === 1;
}

export async function processNotificationJob(
  jobId: string,
  send: AlertSender = configuredSender(),
  now = new Date()
): Promise<"sent" | "retry" | "dead" | "skipped"> {
  if (!(await claimJob(jobId, now))) return "skipped";
  const job = await prisma.notificationJob.findUniqueOrThrow({
    where: { id: jobId },
    include: {
      lead: { select: { id: true, product: true, alsoLifeInterest: true, callbackWindow: true, source: true, createdAt: true } },
    },
  });
  try {
    const result = await send(buildStaffAlert(job.id, job.lead));
    await prisma.notificationJob.update({
      where: { id: job.id },
      data: {
        status: "SENT",
        sentAt: new Date(),
        lockedUntil: null,
        lastError: null,
        provider: result.provider,
        providerMessageId: result.messageId?.slice(0, 120) ?? null,
      },
    });
    log.info("notification.sent", { jobId: job.id, leadId: job.leadId, provider: result.provider, attempt: job.attempts });
    return "sent";
  } catch (err) {
    const dead = job.attempts >= job.maxAttempts;
    const message = safeErrorMessage(err);
    await prisma.notificationJob.update({
      where: { id: job.id },
      data: {
        status: dead ? "DEAD" : "FAILED",
        lockedUntil: null,
        lastError: message,
        nextAttemptAt: new Date(now.getTime() + backoffMs(job.attempts)),
      },
    });
    log.warn("notification.failed", { jobId: job.id, leadId: job.leadId, attempt: job.attempts, dead, error: message });
    return dead ? "dead" : "retry";
  }
}

export async function processDueNotifications(
  opts: { limit?: number; send?: AlertSender; now?: Date } = {}
): Promise<Record<string, number>> {
  const now = opts.now ?? new Date();
  const due = await prisma.notificationJob.findMany({
    where: {
      status: { in: ["PENDING", "FAILED", "PROCESSING"] },
      nextAttemptAt: { lte: now },
      OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
    },
    orderBy: { nextAttemptAt: "asc" },
    take: opts.limit ?? 20,
    select: { id: true },
  });
  const counts: Record<string, number> = { sent: 0, retry: 0, dead: 0, skipped: 0 };
  const send = opts.send ?? configuredSender();
  for (const { id } of due) counts[await processNotificationJob(id, send, now)]++;
  return counts;
}
