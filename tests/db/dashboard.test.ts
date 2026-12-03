import { beforeAll, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { submitLead } from "@/lib/leads";
import { reportForPeriod, todayLocal, listLeads } from "@/lib/dashboard";
import { leadPayload, resetDatabase } from "./helpers";

const session = { current: null as null | { user: { id: string } } };
vi.mock("@/auth", () => ({ auth: async () => session.current, signOut: vi.fn(), signIn: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const actions = await import("@/app/dashboard/actions");

let staffId = "";
beforeAll(async () => {
  await resetDatabase();
  const staff = await prisma.staffUser.create({
    data: { email: "trent.test@example.com", name: "Trent (test)", passwordHash: await bcrypt.hash("not-a-real-password", 4), role: "ADMIN" },
  });
  staffId = staff.id;
});

function fd(entries: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.set(k, v);
  return f;
}

async function createLead(overrides: Record<string, unknown> = {}) {
  const r = await submitLead(leadPayload(overrides), { ipHash: null });
  if (r.kind !== "created") throw new Error("expected created");
  return r.leadId;
}

describe("dashboard authorization", () => {
  it("unauthorized callers cannot change a lead", async () => {
    const leadId = await createLead();
    session.current = null;
    await expect(actions.changeStatusAction(fd({ leadId, status: "QUOTED" }))).rejects.toMatchObject({
      digest: expect.stringContaining("/staff/sign-in"),
    });
    session.current = { user: { id: "someone-who-does-not-exist" } };
    await expect(actions.changeStatusAction(fd({ leadId, status: "QUOTED" }))).rejects.toBeTruthy();
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: leadId } })).status).toBe("NEW");
  });
});

describe("lead status changes and milestones", () => {
  it("tracks call attempts, first contact, status history, and preserves milestone timestamps", async () => {
    session.current = { user: { id: staffId } };
    const leadId = await createLead({ alsoLifeInterest: true });

    await actions.logCallAttemptAction(fd({ leadId, outcome: "NO_ANSWER" }));
    let lead = await prisma.lead.findUniqueOrThrow({ where: { id: leadId } });
    expect(lead).toMatchObject({ callAttemptCount: 1, status: "NEW", firstContactAt: null });

    await actions.logCallAttemptAction(fd({ leadId, outcome: "CONNECTED", note: "Prefers mornings" }));
    lead = await prisma.lead.findUniqueOrThrow({ where: { id: leadId } });
    expect(lead.callAttemptCount).toBe(2);
    expect(lead.status).toBe("CONTACTED");
    const firstContact = lead.firstContactAt!;
    expect(firstContact).toBeInstanceOf(Date);

    await actions.changeStatusAction(fd({ leadId, status: "QUOTED" }));
    await actions.changeStatusAction(fd({ leadId, status: "BOUND" }));
    await actions.lifeMilestoneAction(fd({ leadId, milestone: "APPLICATION_SUBMITTED" }));
    lead = await prisma.lead.findUniqueOrThrow({ where: { id: leadId } });
    expect(lead.status).toBe("BOUND");
    expect(lead.firstContactAt?.getTime()).toBe(firstContact.getTime()); // preserved
    expect(lead.quotedAt && lead.boundAt && lead.qualifiedAt && lead.applicationSubmittedAt).toBeTruthy();

    // A second CONNECTED attempt never moves the first-contact timestamp.
    await actions.logCallAttemptAction(fd({ leadId, outcome: "CONNECTED" }));
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: leadId } })).firstContactAt?.getTime()).toBe(firstContact.getTime());

    const history = await prisma.leadEvent.findMany({ where: { leadId, type: "STATUS_CHANGE" }, orderBy: { createdAt: "asc" } });
    expect(history.map((h) => `${h.fromStatus}->${h.toStatus}`)).toEqual(["NEW->CONTACTED", "CONTACTED->QUOTED", "QUOTED->BOUND"]);
    expect(history.every((h) => h.staffUserId === staffId)).toBe(true);
  });

  it("life leads use Application Submitted / Policy Issued and reject Bound", async () => {
    session.current = { user: { id: staffId } };
    const leadId = await createLead({ product: "LIFE", landingProduct: "LIFE" });
    await actions.changeStatusAction(fd({ leadId, status: "POLICY_ISSUED" }));
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: leadId } });
    expect(lead.status).toBe("POLICY_ISSUED");
    expect(lead.applicationSubmittedAt && lead.policyIssuedAt).toBeTruthy();
    await expect(actions.changeStatusAction(fd({ leadId, status: "BOUND" }))).rejects.toThrow(/not allowed/);
  });
});

describe("queue and reports", () => {
  it("lists Home & Auto first and filters by product", async () => {
    await createLead({ product: "AUTO", landingProduct: "AUTO" });
    const all = await listLeads({});
    const firstNonBundle = all.findIndex((l) => l.product !== "HOME_AUTO");
    expect(all.slice(firstNonBundle).every((l) => l.product !== "HOME_AUTO")).toBe(true);
    expect((await listLeads({ product: "AUTO" })).every((l) => l.product === "AUTO")).toBe(true);
  });

  it("computes household metrics with spend and a GiveawayPad baseline", async () => {
    session.current = { user: { id: staffId } };
    const today = todayLocal();
    await actions.addSpendAction(fd({ source: "google_ads", periodStart: today, periodEnd: today, amount: "500.00" }));
    await actions.addBaselineAction(
      fd({ label: "GiveawayPad", periodStart: "2026-10-01", periodEnd: "2026-10-31", requests: "300", contacted: "90", quoted: "12", bound: "3", cost: "900" })
    );
    const report = await reportForPeriod(today, today);
    const g = report.rows.find((r) => r.source === "google_ads")!;
    expect(g.spendCents).toBe(50000);
    expect(g.householdsQuoted).toBeGreaterThanOrEqual(2);
    expect(g.costPerQuotedCents).toBe(Math.round(50000 / g.householdsQuoted));
    expect(g.households).toBeLessThanOrEqual(g.requests);
    expect(report.baselines[0].metrics).toMatchObject({ source: "GiveawayPad", costPerQuotedCents: 7500, costPerBoundCents: 30000 });
  });
});
