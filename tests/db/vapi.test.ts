import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { submitLead } from "@/lib/leads";
import { processDueAiCalls, handleVapiWebhook, revokeAiCallConsent } from "@/lib/ai-calls";
import { leadPayload, resetDatabase } from "./helpers";

// Simulated Vapi: fetch is mocked, the base URL is a reserved test domain, and only synthetic
// 555-01xx numbers are used. No real calls can be placed.
const VAPI_ENV = {
  VAPI_ENABLED: "true",
  VAPI_API_KEY: "test-key",
  VAPI_ASSISTANT_ID: "asst_test",
  VAPI_PHONE_NUMBER_ID: "pn_test",
  VAPI_WEBHOOK_SECRET: "whsec_test",
  VAPI_BASE_URL: "https://vapi.test.invalid",
  VAPI_CONSENT_TEXT: "Yes, an automated assistant may call me to schedule my callback. (TEST COPY)",
  VAPI_CONSENT_VERSION: "test-v1",
  VAPI_CALLING_HOURS: "sun-sat 00:00-24:00",
};

const fetchMock = vi.fn();
beforeAll(resetDatabase);
beforeEach(() => {
  for (const [k, v] of Object.entries(VAPI_ENV)) vi.stubEnv(k, v);
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function consentedLead(overrides: Record<string, unknown> = {}) {
  const r = await submitLead(
    leadPayload({ aiCallConsent: true, aiCallConsentVersion: "test-v1", callbackWindow: "ASAP", ...overrides }),
    { ipHash: null }
  );
  if (r.kind !== "created") throw new Error("expected created");
  return r.leadId;
}

describe("AI callback (simulated)", () => {
  it("is off by default: no consent recorded, no job, no provider calls", async () => {
    vi.stubEnv("VAPI_ENABLED", "false");
    const leadId = await consentedLead();
    expect(await prisma.callConsent.count({ where: { leadId } })).toBe(0);
    expect(await prisma.aiCallJob.count({ where: { leadId } })).toBe(0);
    await processDueAiCalls();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not schedule without opt-in or with stale consent copy", async () => {
    const noOptIn = await consentedLead({ aiCallConsent: false });
    const stale = await consentedLead({ aiCallConsentVersion: "old-version" });
    expect(await prisma.aiCallJob.count({ where: { leadId: { in: [noOptIn, stale] } } })).toBe(0);
  });

  it("records exact consent, dials with minimal variables, and processes webhooks idempotently", async () => {
    const leadId = await consentedLead();
    const consent = await prisma.callConsent.findUniqueOrThrow({ where: { leadId } });
    expect(consent).toMatchObject({ consentVersion: "test-v1", consentText: VAPI_ENV.VAPI_CONSENT_TEXT });
    expect(consent.phoneE164).toMatch(/^\+1801555/);

    fetchMock.mockResolvedValueOnce(json({ id: "call_sim_1", status: "queued" }, 201));
    await processDueAiCalls();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://vapi.test.invalid/call");
    const body = JSON.parse(init.body);
    expect(body.assistantId).toBe("asst_test");
    expect(Object.keys(body.assistantOverrides.variableValues).sort()).toEqual(
      ["agencyName", "agencyPhone", "callbackWindow", "firstName", "productLabel"].sort()
    );
    expect(JSON.stringify(body)).not.toContain("example.com"); // no email
    expect(JSON.stringify(body)).not.toContain("84101"); // no ZIP
    expect(body.assistantOverrides.artifactPlan.recordingEnabled).toBe(false);

    const job = await prisma.aiCallJob.findFirstOrThrow({ where: { leadId } });
    expect(job).toMatchObject({ status: "CALL_CREATED", vapiCallId: "call_sim_1" });

    const report = {
      type: "end-of-call-report",
      endedReason: "customer-ended-call",
      timestamp: 1767225600000,
      call: { id: "call_sim_1" },
      analysis: { structuredData: { outcome: "callback_confirmed", callbackTime: "Thursday 10 a.m." } },
      transcript: "SHOULD NOT BE STORED",
    };
    expect(await handleVapiWebhook({ type: "status-update", status: "in-progress", call: { id: "call_sim_1" }, timestamp: 1 })).toBe("processed");
    expect(await handleVapiWebhook(report)).toBe("processed");
    expect(await handleVapiWebhook(report)).toBe("duplicate");
    // Late, out-of-order status doesn't regress a completed call.
    expect(await handleVapiWebhook({ type: "status-update", status: "ringing", call: { id: "call_sim_1" }, timestamp: 2 })).toBe("processed");

    const done = await prisma.aiCallJob.findFirstOrThrow({ where: { leadId } });
    expect(done).toMatchObject({ status: "COMPLETED", outcome: "callback_confirmed", confirmedCallbackText: "Thursday 10 a.m." });
    expect(await prisma.leadEvent.count({ where: { leadId, type: "AI_CALL" } })).toBe(1);
    const stored = JSON.stringify(await prisma.lead.findUniqueOrThrow({ where: { id: leadId }, include: { aiCalls: true, events: true } }));
    expect(stored).not.toContain("SHOULD NOT BE STORED");
  });

  it("after a timeout, reconciles with the provider instead of dialing again", async () => {
    const leadId = await consentedLead();
    fetchMock.mockRejectedValueOnce(Object.assign(new Error("timed out"), { name: "TimeoutError" }));
    await processDueAiCalls();
    let job = await prisma.aiCallJob.findFirstOrThrow({ where: { leadId } });
    expect(job.status).toBe("RECONCILING");

    // Reconcile pass: provider shows the call was in fact created.
    fetchMock.mockResolvedValueOnce(json([{ id: "call_sim_2", status: "ringing", metadata: { aiCallJobId: job.id } }]));
    await processDueAiCalls(new Date(Date.now() + 61_000));
    job = await prisma.aiCallJob.findFirstOrThrow({ where: { leadId } });
    expect(job).toMatchObject({ status: "CALL_CREATED", vapiCallId: "call_sim_2" });
    const posts = fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(posts).toHaveLength(1); // never a second dial
  });

  it("retries only after confirming no call exists", async () => {
    const leadId = await consentedLead();
    fetchMock.mockRejectedValueOnce(Object.assign(new Error("network"), { name: "TypeError" }));
    await processDueAiCalls();
    const job = await prisma.aiCallJob.findFirstOrThrow({ where: { leadId } });
    fetchMock.mockResolvedValueOnce(json([])); // provider: no such call
    fetchMock.mockResolvedValueOnce(json({ id: "call_sim_3" }, 201)); // redial
    await processDueAiCalls(new Date(Date.now() + 4 * 60_000));
    const after = await prisma.aiCallJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(after).toMatchObject({ status: "CALL_CREATED", vapiCallId: "call_sim_3", attempts: 2 });
  });

  it("rechecks suppression, revocation, staff contact, and hours before dialing", async () => {
    const revoked = await consentedLead();
    await revokeAiCallConsent(revoked, "test_revoke", null);
    expect((await prisma.aiCallJob.findFirstOrThrow({ where: { leadId: revoked } })).status).toBe("CANCELLED");

    const engaged = await consentedLead();
    await prisma.lead.update({ where: { id: engaged }, data: { status: "CONTACTED", firstContactAt: new Date() } });

    const giveaway = await consentedLead();
    await prisma.lead.update({ where: { id: giveaway }, data: { source: "giveawaypad" } });

    const suppressed = await consentedLead();
    const phone = (await prisma.lead.findUniqueOrThrow({ where: { id: suppressed } })).phoneE164;
    await prisma.phoneSuppression.create({ data: { phoneE164: phone, reason: "test_dnc" } });

    await processDueAiCalls();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await prisma.aiCallJob.findFirstOrThrow({ where: { leadId: engaged } })).toMatchObject({ status: "SKIPPED", skipReason: "staff_already_engaged" });
    expect(await prisma.aiCallJob.findFirstOrThrow({ where: { leadId: giveaway } })).toMatchObject({ status: "SKIPPED", skipReason: "giveaway_source" });
    expect(await prisma.aiCallJob.findFirstOrThrow({ where: { leadId: suppressed } })).toMatchObject({ status: "SKIPPED", skipReason: "suppressed" });
  });

  it("outside calling hours, schedules for the selected window instead of dialing now", async () => {
    vi.stubEnv("VAPI_CALLING_HOURS", "mon-fri 09:00-18:00");
    // 03:00 Mountain on a Wednesday
    const now = new Date("2026-12-02T10:00:00Z");
    const r = await submitLead(
      leadPayload({ aiCallConsent: true, aiCallConsentVersion: "test-v1", callbackWindow: "AFTERNOON" }),
      { ipHash: null, now }
    );
    if (r.kind !== "created") throw new Error("expected created");
    const job = await prisma.aiCallJob.findFirstOrThrow({ where: { leadId: r.leadId } });
    expect(job.status).toBe("SCHEDULED");
    expect(job.scheduledFor?.toISOString()).toBe("2026-12-02T19:00:00.000Z"); // 12:00 MST same day
    // Keep this synthetic job out of later tests' dial passes.
    await prisma.aiCallJob.update({ where: { id: job.id }, data: { status: "CANCELLED" } });
  });

  it("an evening window outside calling hours is left for Trent", async () => {
    vi.stubEnv("VAPI_CALLING_HOURS", "mon-fri 09:00-17:00");
    const leadId = await consentedLead({ callbackWindow: "EVENING" });
    expect(await prisma.aiCallJob.findFirstOrThrow({ where: { leadId } })).toMatchObject({ status: "LEFT_FOR_AGENT" });
  });

  it("opt-out during the call suppresses the number", async () => {
    const leadId = await consentedLead();
    fetchMock.mockResolvedValueOnce(json({ id: "call_sim_optout" }, 201));
    await processDueAiCalls();
    await handleVapiWebhook({
      type: "end-of-call-report",
      endedReason: "customer-ended-call",
      call: { id: "call_sim_optout" },
      analysis: { structuredData: { outcome: "opted_out" } },
    });
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: leadId }, include: { consent: true } });
    expect(lead.consent?.revokedAt).toBeTruthy();
    expect(await prisma.phoneSuppression.findUnique({ where: { phoneE164: lead.phoneE164 } })).toBeTruthy();
  });
});
