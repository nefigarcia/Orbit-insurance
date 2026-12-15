import { describe, expect, it } from "vitest";
import { normalizeMysqlUrl, assembleMysqlUrl, databaseIdentity, resolveDatabaseUrl } from "@/lib/database-url.mjs";
import { normalizeUsPhone, formatUsPhone } from "@/lib/phone";
import { isUtahZip, checkUtahEligibility } from "@/lib/utah";
import { parseWeeklyHours, nextEligibleStart, isWithinHours, describeWeeklyHours, zonedTimeToUtc } from "@/lib/hours";
import { sanitizeAttribution, deriveSource } from "@/lib/attribution";
import { computeSourceMetrics, baselineMetrics, type MetricLead } from "@/lib/metrics";
import { milestoneUpdates, allowedStatuses } from "@/lib/lead-status";
import { backoffMs, buildStaffAlert } from "@/lib/notifications";
import { verifyVapiRequest } from "@/lib/vapi";
import { webhookDedupeKey } from "@/lib/ai-calls";
import { prepareLead } from "@/lib/leads";
import { issueFormToken, checkFormToken } from "@/lib/security";
import { PRODUCT_PAGES, QUOTE_SLUGS, offersLifeAddOn } from "@/lib/products";

describe("database URL normalization", () => {
  it("encodes an unencoded @ in the password", () => {
    const out = normalizeMysqlUrl("mysql://user_a:p@ss@word@db.example.com:3306/app");
    expect(out).toBe("mysql://user_a:p%40ss%40word@db.example.com:3306/app");
    expect(new URL(out).password).toBe("p%40ss%40word");
    expect(databaseIdentity(out)).toBe("db.example.com:3306/app");
  });
  it("does not double-encode already-encoded credentials", () => {
    expect(normalizeMysqlUrl("mysql://u:p%40ss@h:3306/d")).toBe("mysql://u:p%40ss@h:3306/d");
  });
  it("encodes other reserved characters and strips quotes", () => {
    expect(normalizeMysqlUrl('"mysql://u:a/b#c?d@h/d"')).toBe("mysql://u:a%2Fb%23c%3Fd@h/d");
  });
  it("assembles from separate values", () => {
    expect(assembleMysqlUrl({ DB_HOST: "h", DB_USER: "u", DB_PASSWORD: "p@:x", DB_NAME: "d" })).toBe(
      "mysql://u:p%40%3Ax@h:3306/d"
    );
    expect(resolveDatabaseUrl({ DB_HOST: "h", DB_USER: "u", DB_NAME: "d", DB_PORT: "3307" })).toBe("mysql://u@h:3307/d");
  });
  it("errors never include the URL", () => {
    try {
      normalizeMysqlUrl("postgres://secretuser:secretpass@h/d");
      throw new Error("should have thrown");
    } catch (e) {
      expect(String(e)).not.toContain("secret");
    }
  });
});

describe("phone", () => {
  it("normalizes US numbers", () => {
    expect(normalizeUsPhone("(801) 555-0142")).toBe("+18015550142");
    expect(normalizeUsPhone("1-801-555-0142")).toBe("+18015550142");
    expect(normalizeUsPhone("801.555.0142")).toBe("+18015550142");
    expect(formatUsPhone("+18015550142")).toBe("(801) 555-0142");
  });
  it("rejects invalid numbers", () => {
    for (const bad of ["555-0142", "0015550142", "8011550142", "4115550142", "+44 20 7946 0958"]) {
      expect(normalizeUsPhone(bad)).toBeNull();
    }
  });
});

describe("Utah eligibility (server-side)", () => {
  it("accepts Utah ZIPs only", () => {
    expect(isUtahZip("84101")).toBe(true);
    expect(isUtahZip("84790")).toBe(true);
    expect(isUtahZip("83201")).toBe(false); // Idaho
    expect(isUtahZip("89101")).toBe(false); // Nevada
    expect(isUtahZip("84000")).toBe(false);
  });
  it("requires confirmation and a Utah ZIP", () => {
    expect(checkUtahEligibility({ product: "AUTO", zip: "84101", utahConfirmed: true }).eligible).toBe(true);
    const noConfirm = checkUtahEligibility({ product: "LIFE", zip: "84101", utahConfirmed: false });
    expect(noConfirm).toMatchObject({ eligible: false, field: "utahConfirmed" });
    const outOfState = checkUtahEligibility({ product: "HOME", zip: "85004", utahConfirmed: true });
    expect(outOfState).toMatchObject({ eligible: false, field: "zip" });
    if (!outOfState.eligible) expect(outOfState.message).toMatch(/located in Utah/);
  });
});

describe("prepareLead (validation without database)", () => {
  const base = () => ({
    submissionKey: "test-key-0000000000001",
    formToken: issueFormToken(Date.now() - 10_000),
    name: "Synthetic Tester",
    phone: "801-555-0142",
    email: "",
    zip: "84101",
    product: "HOME_AUTO",
    landingProduct: "HOME_AUTO",
    alsoLifeInterest: true,
    callbackWindow: "MORNING",
    utahConfirmed: true,
  });

  it.each(QUOTE_SLUGS)("accepts a valid %s request", (slug) => {
    const p = PRODUCT_PAGES[slug].product;
    expect(prepareLead({ ...base(), product: p, landingProduct: p }).kind).toBe("ready");
  });
  it("rejects out-of-state ZIP with a clear message", () => {
    const r = prepareLead({ ...base(), zip: "83702" });
    expect(r.kind).toBe("ineligible");
  });
  it("validates business requests by the business location", () => {
    expect(prepareLead({ ...base(), product: "BUSINESS", landingProduct: "BUSINESS" }).kind).toBe("ready");
    const r = prepareLead({ ...base(), product: "BUSINESS", landingProduct: "BUSINESS", zip: "89101" });
    expect(r).toMatchObject({ kind: "ineligible" });
    if (r.kind === "ineligible") expect(r.message).toMatch(/businesses located in Utah/);
  });
  it("offers the life add-on only on home and auto flows", () => {
    expect(["HOME_AUTO", "AUTO", "HOME", "LIFE", "BUSINESS"].map((p) => offersLifeAddOn(p as never))).toEqual([true, true, true, false, false]);
  });
  it("rejects unconfirmed Utah location even with a Utah ZIP", () => {
    expect(prepareLead({ ...base(), utahConfirmed: false }).kind).toBe("ineligible");
  });
  it("does not use phone area code for eligibility", () => {
    // Out-of-state area code, Utah home: eligible. Utah area code, Idaho home: not eligible.
    expect(prepareLead({ ...base(), phone: "208-555-0142" }).kind).toBe("ready");
    expect(prepareLead({ ...base(), phone: "801-555-0142", zip: "83201" }).kind).toBe("ineligible");
  });
  it("returns field errors", () => {
    const r = prepareLead({ ...base(), phone: "123", email: "nope", name: "" });
    expect(r.kind).toBe("invalid");
    if (r.kind === "invalid") expect(Object.keys(r.fieldErrors).sort()).toEqual(["email", "name", "phone"]);
  });
  it("treats honeypot and instant submissions as spam", () => {
    expect(prepareLead({ ...base(), website: "http://spam" }).kind).toBe("spam");
    expect(prepareLead({ ...base(), formToken: issueFormToken(Date.now()) }).kind).toBe("spam");
  });
  it("rejects forged or expired form tokens", () => {
    expect(prepareLead({ ...base(), formToken: "123.abc" }).kind).toBe("stale_form");
    expect(checkFormToken(issueFormToken(Date.now() - 25 * 3600_000))).toBe("expired");
  });
});

describe("hours", () => {
  const tz = "America/Denver";
  const office = parseWeeklyHours("mon-fri 09:00-17:00; sat 10:00-13:00");

  it("describes hours", () => {
    expect(describeWeeklyHours(office)).toBe("Mon–Fri 9 a.m.–5 p.m.; Sat 10 a.m.–1 p.m.");
  });
  it("converts Mountain time across DST", () => {
    expect(zonedTimeToUtc(2026, 1, 15, 9 * 60, tz).toISOString()).toBe("2026-01-15T16:00:00.000Z"); // MST
    expect(zonedTimeToUtc(2026, 7, 15, 9 * 60, tz).toISOString()).toBe("2026-07-15T15:00:00.000Z"); // MDT
  });
  it("detects staffed hours", () => {
    expect(isWithinHours(office, new Date("2026-12-02T17:30:00Z"), tz)).toBe(true); // Wed 10:30 MST
    expect(isWithinHours(office, new Date("2026-12-03T01:00:00Z"), tz)).toBe(false); // Wed 18:00 MST
    expect(isWithinHours(office, new Date("2026-12-06T18:00:00Z"), tz)).toBe(false); // Sunday
  });
  it("schedules into the next eligible window", () => {
    const calling = parseWeeklyHours("mon-fri 09:00-18:00");
    // Friday 19:00 MST, morning window -> Monday 09:00 MST
    const r = nextEligibleStart(new Date("2026-12-05T02:00:00Z"), tz, calling, [540, 720]);
    expect(r?.toISOString()).toBe("2026-12-07T16:00:00.000Z");
    // Wednesday 10:30 MST, ASAP -> now
    const now = new Date("2026-12-02T17:30:00Z");
    expect(nextEligibleStart(now, tz, calling, null)?.toISOString()).toBe(now.toISOString());
    // Evening window entirely outside calling hours -> none
    expect(nextEligibleStart(now, tz, parseWeeklyHours("mon-fri 09:00-17:00"), [17 * 60, 19 * 60])).toBeNull();
  });
});

describe("attribution", () => {
  it("whitelists fields and drops PII-looking values", () => {
    const a = sanitizeAttribution({
      landingPath: "/quote/auto?name=Jane",
      utmSource: "google",
      utmMedium: "cpc",
      utmCampaign: "jane@example.com",
      utmTerm: "call 801-555-0142",
      gclid: "EAIaIQobChMI_test-click_id",
    });
    expect(a.landingPath).toBe("/quote/auto");
    expect(a.utmCampaign).toBeNull();
    expect(a.utmTerm).toBeNull();
    expect(a.gclid).toBe("EAIaIQobChMI_test-click_id");
    expect(deriveSource(a)).toBe("google_ads");
  });
  it("respects click-ID opt-out", () => {
    const a = sanitizeAttribution({ gclid: "EAIaIQobChMI_test-click_id", clickIdsPermitted: false, utmSource: "google", utmMedium: "cpc" });
    expect(a.gclid).toBeNull();
    expect(deriveSource(a)).toBe("google_ads");
  });
  it("derives meta_ads from an fbclid click or paid Meta UTMs", () => {
    expect(deriveSource(sanitizeAttribution({}), true)).toBe("meta_ads");
    expect(deriveSource(sanitizeAttribution({ utmSource: "facebook", utmMedium: "paid_social" }))).toBe("meta_ads");
    expect(deriveSource(sanitizeAttribution({ utmSource: "instagram", utmMedium: "cpc" }))).toBe("meta_ads");
    expect(deriveSource(sanitizeAttribution({ utmSource: "facebook", utmMedium: "social" }))).toBe("facebook");
  });
  it("derives organic and direct", () => {
    expect(deriveSource(sanitizeAttribution({ referrerHost: "www.google.com" }))).toBe("google_organic");
    expect(deriveSource(sanitizeAttribution({}))).toBe("direct");
  });
});

describe("metrics", () => {
  const lead = (o: Partial<MetricLead>): MetricLead => ({
    source: "google_ads",
    phoneE164: "+18015550100",
    firstContactAt: null,
    quotedAt: null,
    applicationSubmittedAt: null,
    boundAt: null,
    policyIssuedAt: null,
    callAttemptCount: 0,
    ...o,
  });
  it("counts a bundle once and dedupes repeat households", () => {
    const d = new Date();
    const { rows, total } = computeSourceMetrics(
      [
        lead({ phoneE164: "+18015550101", firstContactAt: d, quotedAt: d, boundAt: d, callAttemptCount: 2 }), // bundle lead
        lead({ phoneE164: "+18015550101", callAttemptCount: 1 }), // repeat inquiry, same household
        lead({ phoneE164: "+18015550102", firstContactAt: d, applicationSubmittedAt: d }), // life
        lead({ source: "direct", phoneE164: "+18015550103" }),
      ],
      [{ source: "google_ads", amountCents: 60000 }]
    );
    const g = rows.find((r) => r.source === "google_ads")!;
    expect(g).toMatchObject({ requests: 3, households: 2, householdsContacted: 2, householdsQuoted: 2, householdsBound: 1, callAttempts: 3 });
    expect(g.costPerQuotedCents).toBe(30000);
    expect(g.costPerBoundCents).toBe(60000);
    expect(rows.find((r) => r.source === "direct")!.spendCents).toBeNull();
    expect(total.households).toBe(3);
  });
  it("computes baseline cost metrics from aggregates", () => {
    expect(baselineMetrics({ label: "GiveawayPad", requests: 400, contacted: 120, quoted: 20, bound: 4, costCents: 100000 })).toMatchObject({
      costPerQuotedCents: 5000,
      costPerBoundCents: 25000,
    });
  });
});

describe("lead status milestones", () => {
  const empty = { firstContactAt: null, qualifiedAt: null, quotedAt: null, boundAt: null, lostAt: null, applicationSubmittedAt: null, policyIssuedAt: null };
  it("backfills implied milestones and never overwrites", () => {
    const now = new Date("2026-12-02T18:00:00Z");
    expect(Object.keys(milestoneUpdates(empty, "BOUND", now)).sort()).toEqual(["boundAt", "firstContactAt", "qualifiedAt", "quotedAt"]);
    const earlier = new Date("2026-11-01T00:00:00Z");
    expect(milestoneUpdates({ ...empty, firstContactAt: earlier }, "CONTACTED", now)).toEqual({});
  });
  it("limits life statuses to life leads", () => {
    expect(allowedStatuses("LIFE")).toContain("POLICY_ISSUED");
    expect(allowedStatuses("LIFE")).not.toContain("BOUND");
    expect(allowedStatuses("HOME_AUTO")).not.toContain("APPLICATION_SUBMITTED");
  });
});

describe("notifications", () => {
  it("backs off exponentially with a cap", () => {
    expect([1, 2, 3, 7, 12].map((a) => backoffMs(a) / 60000)).toEqual([1, 2, 4, 60, 60]);
  });
  it("alert contains a dashboard link and no personal information", () => {
    const alert = buildStaffAlert("job1", {
      id: "lead123",
      product: "HOME_AUTO",
      alsoLifeInterest: true,
      callbackWindow: "MORNING",
      source: "google_ads",
      createdAt: new Date("2026-12-02T17:00:00Z"),
    });
    expect(alert.text).toContain("/dashboard/leads/lead123");
    expect(alert.subject).toBe("New quote request: Home & Auto bundle + life interest");
    expect(alert.text).not.toMatch(/\d{3}[-) ]\d{3}-\d{4}|@/);
  });
});

describe("vapi webhook auth and dedupe", () => {
  it("verifies the shared secret in constant time", () => {
    expect(verifyVapiRequest(new Headers({ "x-vapi-secret": "s3cret" }), "s3cret")).toBe(true);
    expect(verifyVapiRequest(new Headers({ authorization: "Bearer s3cret" }), "s3cret")).toBe(true);
    expect(verifyVapiRequest(new Headers({ "x-vapi-secret": "wrong!" }), "s3cret")).toBe(false);
    expect(verifyVapiRequest(new Headers(), "s3cret")).toBe(false);
  });
  it("derives a stable dedupe key per event", () => {
    const m = { type: "status-update", status: "ringing", call: { id: "c1" }, timestamp: 1 };
    expect(webhookDedupeKey(m)).toBe(webhookDedupeKey({ ...m }));
    expect(webhookDedupeKey(m)).not.toBe(webhookDedupeKey({ ...m, status: "ended" }));
  });
});
