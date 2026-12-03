import { beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { submitLead } from "@/lib/leads";
import { processDueNotifications, processNotificationJob, type AlertSender } from "@/lib/notifications";
import { leadPayload, resetDatabase } from "./helpers";

beforeAll(resetDatabase);

async function newLeadJob() {
  const r = await submitLead(leadPayload(), { ipHash: null });
  if (r.kind !== "created") throw new Error("expected created");
  return { leadId: r.leadId, jobId: r.notificationJobId! };
}

describe("notification retry behavior", () => {
  it("a failed email keeps the lead and retries with backoff until it succeeds", async () => {
    const { leadId, jobId } = await newLeadJob();
    const failing: AlertSender = vi.fn(async () => {
      throw new Error("provider 503");
    });
    const t0 = new Date();
    expect(await processNotificationJob(jobId, failing, t0)).toBe("retry");
    let job = await prisma.notificationJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(job).toMatchObject({ status: "FAILED", attempts: 1, lastError: "Error: provider 503" });
    expect(job.nextAttemptAt.getTime()).toBe(t0.getTime() + 60_000);
    expect(await prisma.lead.findUnique({ where: { id: leadId } })).not.toBeNull();

    // Not due yet: skipped, attempt count unchanged.
    expect(await processNotificationJob(jobId, failing, new Date(t0.getTime() + 30_000))).toBe("skipped");

    const ok: AlertSender = vi.fn(async (alert) => {
      // Alert content never includes the applicant's details.
      expect(alert.text).not.toContain("Synthetic Tester");
      expect(alert.text).not.toContain("555");
      expect(alert.text).not.toContain("example.com");
      return { provider: "test", messageId: "m1" };
    });
    const counts = await processDueNotifications({ send: ok, now: new Date(t0.getTime() + 61_000) });
    expect(counts.sent).toBeGreaterThanOrEqual(1);
    job = await prisma.notificationJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(job).toMatchObject({ status: "SENT", attempts: 2, provider: "test", lastError: null });
    expect(ok).toHaveBeenCalled();

    // Already sent: never re-sent.
    expect(await processNotificationJob(jobId, ok, new Date(t0.getTime() + 3600_000))).toBe("skipped");
  });

  it("marks the job DEAD after max attempts (lead still visible on dashboard)", async () => {
    const { leadId, jobId } = await newLeadJob();
    await prisma.notificationJob.update({ where: { id: jobId }, data: { maxAttempts: 2 } });
    const failing: AlertSender = async () => {
      throw new Error("down");
    };
    let now = new Date();
    expect(await processNotificationJob(jobId, failing, now)).toBe("retry");
    now = new Date(now.getTime() + 61_000);
    expect(await processNotificationJob(jobId, failing, now)).toBe("dead");
    expect((await prisma.notificationJob.findUniqueOrThrow({ where: { id: jobId } })).status).toBe("DEAD");
    expect(await prisma.lead.findUnique({ where: { id: leadId } })).not.toBeNull();
  });

  it("concurrent workers send exactly once", async () => {
    const { jobId } = await newLeadJob();
    const send = vi.fn(async () => ({ provider: "test" }));
    const results = await Promise.all([processNotificationJob(jobId, send), processNotificationJob(jobId, send)]);
    expect(results.sort()).toEqual(["sent", "skipped"]);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
