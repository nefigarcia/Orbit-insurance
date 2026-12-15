import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { submitLead } from "@/lib/leads";
import { hitRateLimit } from "@/lib/rate-limit";
import { QUOTE_SLUGS, PRODUCT_PAGES, offersLifeAddOn } from "@/lib/products";
import { leadPayload, resetDatabase, syntheticPhone } from "./helpers";

beforeAll(resetDatabase);

describe("public quote flows (synthetic leads)", () => {
  it.each(QUOTE_SLUGS)("saves lead, attribution, history, and notification job atomically: %s", async (slug) => {
    const product = PRODUCT_PAGES[slug].product;
    const r = await submitLead(
      leadPayload({ product, landingProduct: product, alsoLifeInterest: offersLifeAddOn(product), callbackWindow: "MORNING" }),
      { ipHash: null }
    );
    expect(r.kind).toBe("created");
    if (r.kind !== "created") return;
    expect(r.conversionId).toMatch(/^q_[0-9a-f]{24}$/);
    expect(r.callbackWindowLabel).toMatch(/^Morning/);
    const lead = await prisma.lead.findUniqueOrThrow({
      where: { id: r.leadId },
      include: { attribution: true, events: true, notifications: true },
    });
    expect(lead.product).toBe(product);
    expect(lead.alsoLifeInterest).toBe(offersLifeAddOn(product));
    expect(lead.phoneE164).toMatch(/^\+1801555\d{4}$/);
    expect(lead.source).toBe("google_ads");
    expect(lead.attribution?.gclid).toBe("EAIaIQobChMI_synthetic_click");
    expect(lead.attribution?.utmCampaign).toBe("ut-home-auto-test");
    expect(lead.events.map((e) => e.type)).toEqual(["CREATED"]);
    expect(lead.notifications).toHaveLength(1);
    expect(lead.notifications[0].status).toBe("PENDING");
  });

  it("allows a changed product selection and ignores the life add-on for life leads", async () => {
    const r = await submitLead(leadPayload({ product: "LIFE", landingProduct: "AUTO", alsoLifeInterest: true }), { ipHash: null });
    expect(r.kind).toBe("created");
    if (r.kind !== "created") return;
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: r.leadId } });
    expect(lead).toMatchObject({ product: "LIFE", landingProduct: "AUTO", alsoLifeInterest: false });
  });
});

describe("server-side Utah validation", () => {
  it("rejects out-of-state requests without saving anything", async () => {
    const before = await prisma.lead.count();
    const zip = await submitLead(leadPayload({ zip: "83702" }), { ipHash: null });
    const unconfirmed = await submitLead(leadPayload({ product: "LIFE", landingProduct: "LIFE", utahConfirmed: false }), { ipHash: null });
    expect(zip.kind).toBe("ineligible");
    expect(unconfirmed.kind).toBe("ineligible");
    if (unconfirmed.kind === "ineligible") expect(unconfirmed.message).toMatch(/Utah residents/);
    expect(await prisma.lead.count()).toBe(before);
  });
});

describe("duplicate submissions", () => {
  it("double-click / retry with the same key returns the same lead and no new conversion", async () => {
    const payload = leadPayload();
    const [a, b, c] = await Promise.all([
      submitLead(payload, { ipHash: null }),
      submitLead(payload, { ipHash: null }),
      submitLead(payload, { ipHash: null }),
    ]);
    const results = [a, b, c];
    const created = results.filter((r) => r.kind === "created");
    const dupes = results.filter((r) => r.kind === "duplicate");
    expect(created).toHaveLength(1);
    expect(dupes).toHaveLength(2);
    for (const d of dupes) if (d.kind === "duplicate") expect(d.conversionId).toBeNull();
    const ids = new Set(results.map((r) => ("leadId" in r ? r.leadId : null)));
    expect(ids.size).toBe(1);
    expect(await prisma.lead.count({ where: { submissionKey: payload.submissionKey as string } })).toBe(1);
    expect(await prisma.notificationJob.count({ where: { leadId: [...ids][0]! } })).toBe(1);
  });

  it("reload-and-resubmit of the same inquiry is a duplicate; a genuine later inquiry is new", async () => {
    const phone = syntheticPhone();
    const t0 = new Date();
    const first = await submitLead(leadPayload({ phone }), { ipHash: null, now: t0 });
    const reload = await submitLead(leadPayload({ phone }), { ipHash: null, now: new Date(t0.getTime() + 60_000) });
    const otherProduct = await submitLead(leadPayload({ phone, product: "LIFE", landingProduct: "LIFE" }), {
      ipHash: null,
      now: new Date(t0.getTime() + 120_000),
    });
    const later = await submitLead(leadPayload({ phone }), { ipHash: null, now: new Date(t0.getTime() + 31 * 60_000) });
    expect(first.kind).toBe("created");
    expect(reload.kind).toBe("duplicate");
    expect(otherProduct.kind).toBe("created");
    expect(later.kind).toBe("created");
  });
});

describe("rate limiting", () => {
  it("blocks after the limit within a window", async () => {
    const results = [];
    for (let i = 0; i < 4; i++) results.push((await hitRateLimit("test-scope", "203.0.113.9", 3, 600)).ok);
    expect(results).toEqual([true, true, true, false]);
  });
});
