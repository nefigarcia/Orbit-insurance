import { randomBytes } from "node:crypto";
import { prisma, isUniqueViolation } from "./db";
import { leadInputSchema, fieldErrors, type LeadInput } from "./validation";
import { checkUtahEligibility } from "./utah";
import { offersLifeAddOn } from "./products";
import { normalizeUsPhone } from "./phone";
import { sanitizeAttribution, deriveSource } from "./attribution";
import { checkFormToken } from "./security";
import { enqueueNewLeadNotification } from "./notifications";
import { recordConsentAndSchedule } from "./ai-calls";
import { callbackWindowLabel } from "./config";
import { log } from "./log";

export type SubmitResult =
  | {
      kind: "created" | "duplicate";
      leadId: string;
      notificationJobId: string | null;
      reference: string;
      callbackWindow: string;
      callbackWindowLabel: string;
      /** Present only for a brand-new lead, so the client fires exactly one conversion. */
      conversionId: string | null;
    }
  | { kind: "invalid"; fieldErrors: Record<string, string>; message: string }
  | { kind: "ineligible"; field: string; message: string }
  | { kind: "spam" }
  | { kind: "stale_form"; message: string };

/** Window in which the same phone + product is treated as a repeat of the same inquiry. */
function duplicateWindowMs(): number {
  return Number(process.env.DUPLICATE_WINDOW_MINUTES ?? 30) * 60 * 1000;
}

function newConversionId(): string {
  return `q_${randomBytes(12).toString("hex")}`;
}

function referenceFor(conversionId: string): string {
  return conversionId.slice(2, 10).toUpperCase();
}

type Rejection = Extract<SubmitResult, { kind: "invalid" | "ineligible" | "spam" | "stale_form" }>;
export type PreparedLead = { kind: "ready"; input: LeadInput };

/** Pure validation (no database): schema, honeypot, form token, and server-side Utah eligibility. */
export function prepareLead(raw: unknown, now = new Date()): PreparedLead | Rejection {
  const parsed = leadInputSchema.safeParse(raw);
  if (!parsed.success) {
    return { kind: "invalid", fieldErrors: fieldErrors(parsed.error), message: "Please check the highlighted fields." };
  }
  const input = parsed.data;

  // Honeypot: pretend success without saving or emitting a conversion.
  if (input.website && input.website.trim() !== "") return { kind: "spam" };

  const token = checkFormToken(input.formToken, now.getTime());
  if (token === "too_fast") return { kind: "spam" };
  if (token !== "ok") {
    return { kind: "stale_form", message: "This form has expired. Please refresh the page and try again." };
  }

  const eligibility = checkUtahEligibility({ product: input.product, zip: input.zip, utahConfirmed: input.utahConfirmed });
  if (!eligibility.eligible) return { kind: "ineligible", field: eligibility.field, message: eligibility.message };
  return { kind: "ready", input };
}

export async function submitLead(raw: unknown, ctx: { ipHash: string | null; now?: Date }): Promise<SubmitResult> {
  const now = ctx.now ?? new Date();
  const prepared = prepareLead(raw, now);
  if (prepared.kind !== "ready") return prepared;
  return saveLead(prepared.input, { ipHash: ctx.ipHash, now });
}

export async function saveLead(input: LeadInput, ctx: { ipHash: string | null; now: Date }): Promise<SubmitResult> {
  const now = ctx.now;
  const phoneE164 = normalizeUsPhone(input.phone)!;
  const email = input.email ? input.email.toLowerCase() : null;
  const attribution = sanitizeAttribution(input.attribution);
  const source = deriveSource(attribution, input.attribution?.metaClick === true);
  const alsoLifeInterest = offersLifeAddOn(input.product) && input.alsoLifeInterest;

  const asDuplicate = async (leadId: string): Promise<SubmitResult> => {
    const lead = await prisma.lead.findUniqueOrThrow({
      where: { id: leadId },
      select: { id: true, conversionId: true, callbackWindow: true },
    });
    log.info("lead.duplicate", { leadId: lead.id });
    return {
      kind: "duplicate",
      leadId: lead.id,
      notificationJobId: null,
      reference: referenceFor(lead.conversionId),
      callbackWindow: lead.callbackWindow,
      callbackWindowLabel: callbackWindowLabel(lead.callbackWindow),
      conversionId: null,
    };
  };

  // Retry / double-click of the same form instance.
  const sameKey = await prisma.lead.findUnique({ where: { submissionKey: input.submissionKey }, select: { id: true } });
  if (sameKey) return asDuplicate(sameKey.id);

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Same person, same coverage, moments later (e.g. reloaded and resubmitted) => same inquiry.
      const recent = await tx.lead.findFirst({
        where: { phoneE164, product: input.product, createdAt: { gte: new Date(now.getTime() - duplicateWindowMs()) } },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      if (recent) return { kind: "duplicate" as const, duplicateOf: recent.id };

      const lead = await tx.lead.create({
        data: {
          submissionKey: input.submissionKey,
          conversionId: newConversionId(),
          fullName: input.name,
          phoneE164,
          email,
          zip: input.zip,
          product: input.product,
          landingProduct: input.landingProduct,
          alsoLifeInterest,
          callbackWindow: input.callbackWindow,
          utahConfirmed: true,
          source,
          ipHash: ctx.ipHash,
          createdAt: now,
          attribution: { create: attribution },
          events: { create: { type: "CREATED", toStatus: "NEW", detail: `Submitted via ${attribution.landingPath}`.slice(0, 255) } },
        },
      });
      const job = await enqueueNewLeadNotification(tx, lead.id);
      await recordConsentAndSchedule(
        tx,
        lead,
        { accepted: input.aiCallConsent, version: input.aiCallConsentVersion, ipHash: ctx.ipHash },
        now
      );
      return { kind: "created" as const, lead, jobId: job.id };
    });

    if (result.kind === "duplicate") return asDuplicate(result.duplicateOf);
    log.info("lead.created", { leadId: result.lead.id, product: result.lead.product, source });
    return {
      kind: "created",
      leadId: result.lead.id,
      notificationJobId: result.jobId,
      reference: referenceFor(result.lead.conversionId),
      callbackWindow: result.lead.callbackWindow,
      callbackWindowLabel: callbackWindowLabel(result.lead.callbackWindow),
      conversionId: result.lead.conversionId,
    };
  } catch (err) {
    // Concurrent double-submit raced past the pre-check: resolve to the winner.
    if (isUniqueViolation(err, "submissionKey")) {
      const winner = await prisma.lead.findUnique({ where: { submissionKey: input.submissionKey }, select: { id: true } });
      if (winner) return asDuplicate(winner.id);
    }
    throw err;
  }
}
