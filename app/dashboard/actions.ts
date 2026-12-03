"use server";

// Every action re-authorizes on the server. Server actions are public POST endpoints,
// so none of them rely on the page having checked access.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { CallOutcome, LeadStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireStaff } from "@/lib/staff-auth";
import { allowedStatuses, milestoneUpdates, STATUS_LABELS } from "@/lib/lead-status";
import { tracksLifeMilestones, type ProductCode } from "@/lib/products";
import { revokeAiCallConsent } from "@/lib/ai-calls";
import { processNotificationJob } from "@/lib/notifications";
import { signOut } from "@/auth";

const id = z.string().min(1).max(40);

export async function changeStatusAction(formData: FormData) {
  const staff = await requireStaff();
  const leadId = id.parse(formData.get("leadId"));
  const to = z.enum(Object.keys(STATUS_LABELS) as [LeadStatus, ...LeadStatus[]]).parse(formData.get("status"));
  const note = z.string().max(255).optional().parse(formData.get("note") || undefined);
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findUniqueOrThrow({ where: { id: leadId } });
    if (!allowedStatuses(lead.product as ProductCode).includes(to)) throw new Error("Status not allowed for this product");
    if (lead.status === to) return;
    await tx.lead.update({ where: { id: leadId }, data: { status: to, ...milestoneUpdates(lead, to, now) } });
    await tx.leadEvent.create({
      data: { leadId, type: "STATUS_CHANGE", fromStatus: lead.status, toStatus: to, detail: note ?? null, staffUserId: staff.id },
    });
    if (milestoneUpdates(lead, to, now).firstContactAt) {
      await tx.leadEvent.create({ data: { leadId, type: "FIRST_CONTACT", staffUserId: staff.id, detail: "Marked contacted" } });
    }
  });
  revalidatePath(`/dashboard/leads/${leadId}`);
  revalidatePath("/dashboard");
}

const OUTCOMES = ["NO_ANSWER", "LEFT_VOICEMAIL", "BUSY", "WRONG_NUMBER", "CONNECTED"] as const;

export async function logCallAttemptAction(formData: FormData) {
  const staff = await requireStaff();
  const leadId = id.parse(formData.get("leadId"));
  const outcome = z.enum(OUTCOMES).parse(formData.get("outcome")) as CallOutcome;
  const note = z.string().max(500).optional().parse(formData.get("note") || undefined);
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findUniqueOrThrow({ where: { id: leadId } });
    await tx.callAttempt.create({ data: { leadId, outcome, note: note ?? null, staffUserId: staff.id, attemptedAt: now } });
    await tx.leadEvent.create({
      data: { leadId, type: "CALL_ATTEMPT", detail: outcome.replace(/_/g, " ").toLowerCase(), staffUserId: staff.id },
    });
    const data: Parameters<typeof tx.lead.update>[0]["data"] = { callAttemptCount: { increment: 1 } };
    if (outcome === "CONNECTED" && !lead.firstContactAt) {
      data.firstContactAt = now;
      await tx.leadEvent.create({ data: { leadId, type: "FIRST_CONTACT", staffUserId: staff.id, detail: "First successful contact" } });
      if (lead.status === "NEW") {
        data.status = "CONTACTED";
        await tx.leadEvent.create({
          data: { leadId, type: "STATUS_CHANGE", fromStatus: "NEW", toStatus: "CONTACTED", staffUserId: staff.id },
        });
      }
    }
    await tx.lead.update({ where: { id: leadId }, data });
  });
  revalidatePath(`/dashboard/leads/${leadId}`);
}

/** Life milestones for personal-lines leads that also asked about life. */
export async function lifeMilestoneAction(formData: FormData) {
  const staff = await requireStaff();
  const leadId = id.parse(formData.get("leadId"));
  const milestone = z.enum(["APPLICATION_SUBMITTED", "POLICY_ISSUED"]).parse(formData.get("milestone"));
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findUniqueOrThrow({ where: { id: leadId } });
    if (!tracksLifeMilestones({ product: lead.product as ProductCode, alsoLifeInterest: lead.alsoLifeInterest })) {
      throw new Error("Life milestones not tracked for this lead");
    }
    const data =
      milestone === "APPLICATION_SUBMITTED"
        ? lead.applicationSubmittedAt ? null : { applicationSubmittedAt: now }
        : lead.policyIssuedAt ? null : { policyIssuedAt: now, applicationSubmittedAt: lead.applicationSubmittedAt ?? now };
    if (!data) return;
    await tx.lead.update({ where: { id: leadId }, data });
    await tx.leadEvent.create({
      data: { leadId, type: "LIFE_MILESTONE", toStatus: milestone, detail: `Life: ${STATUS_LABELS[milestone]}`, staffUserId: staff.id },
    });
  });
  revalidatePath(`/dashboard/leads/${leadId}`);
}

export async function revokeConsentAction(formData: FormData) {
  const staff = await requireStaff();
  const leadId = id.parse(formData.get("leadId"));
  await revokeAiCallConsent(leadId, "staff_do_not_autodial", staff.id);
  revalidatePath(`/dashboard/leads/${leadId}`);
}

export async function retryNotificationAction(formData: FormData) {
  await requireStaff();
  const jobId = id.parse(formData.get("jobId"));
  const job = await prisma.notificationJob.update({
    where: { id: jobId },
    data: { status: "PENDING", nextAttemptAt: new Date(), lockedUntil: null, maxAttempts: { increment: 3 } },
  });
  await processNotificationJob(jobId);
  revalidatePath(`/dashboard/leads/${job.leadId}`);
}

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const money = z
  .string()
  .regex(/^\d{1,9}(\.\d{1,2})?$/, "Enter an amount like 1250.00")
  .transform((v) => Math.round(Number(v) * 100));

export async function addSpendAction(formData: FormData) {
  const staff = await requireStaff();
  const data = z
    .object({
      source: z.string().trim().min(1).max(64).regex(/^[a-z0-9_.-]+$/i),
      periodStart: dateStr,
      periodEnd: dateStr,
      amount: money,
      note: z.string().max(255).optional(),
    })
    .parse(Object.fromEntries([...formData.entries()].map(([k, v]) => [k, v === "" ? undefined : String(v)])));
  if (data.periodEnd < data.periodStart) throw new Error("Period end must be after start");
  await prisma.campaignSpend.create({
    data: {
      source: data.source.toLowerCase(),
      periodStart: new Date(`${data.periodStart}T00:00:00Z`),
      periodEnd: new Date(`${data.periodEnd}T00:00:00Z`),
      amountCents: data.amount,
      note: data.note ?? null,
      createdById: staff.id,
    },
  });
  revalidatePath("/dashboard/reports");
}

export async function deleteSpendAction(formData: FormData) {
  await requireStaff();
  await prisma.campaignSpend.delete({ where: { id: id.parse(formData.get("id")) } });
  revalidatePath("/dashboard/reports");
}

const count = z.coerce.number().int().min(0).max(1_000_000);

export async function addBaselineAction(formData: FormData) {
  const staff = await requireStaff();
  const d = z
    .object({
      label: z.string().trim().min(1).max(80),
      periodStart: dateStr,
      periodEnd: dateStr,
      requests: count,
      contacted: count,
      quoted: count,
      bound: count,
      cost: money.optional(),
      note: z.string().max(255).optional(),
    })
    .parse(Object.fromEntries([...formData.entries()].map(([k, v]) => [k, v === "" ? undefined : String(v)])));
  await prisma.giveawayBaseline.create({
    data: {
      label: d.label,
      periodStart: new Date(`${d.periodStart}T00:00:00Z`),
      periodEnd: new Date(`${d.periodEnd}T00:00:00Z`),
      requests: d.requests,
      contacted: d.contacted,
      quoted: d.quoted,
      bound: d.bound,
      costCents: d.cost ?? null,
      note: d.note ?? null,
      createdById: staff.id,
    },
  });
  revalidatePath("/dashboard/reports");
}

export async function deleteBaselineAction(formData: FormData) {
  await requireStaff();
  await prisma.giveawayBaseline.delete({ where: { id: id.parse(formData.get("id")) } });
  revalidatePath("/dashboard/reports");
}

export async function signOutAction() {
  await signOut({ redirect: false });
  redirect("/staff/sign-in");
}
