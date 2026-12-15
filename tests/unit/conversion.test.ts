import { beforeEach, describe, expect, it, vi } from "vitest";

// Minimal browser globals for the client helper.
const store = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
});
const nav: { globalPrivacyControl?: boolean } = {};
vi.stubGlobal("navigator", nav);
vi.stubGlobal("window", {});

describe("Google Ads conversion deduplication", () => {
  beforeEach(() => {
    store.clear();
    nav.globalPrivacyControl = false;
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_ADS_ID", "AW-123456789");
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_ADS_CONVERSION_LABEL", "AbCdEf");
  });

  it("fires once per transaction id with no PII", async () => {
    const { fireQuoteConversion } = await import("@/lib/conversion-client");
    const gtag = vi.fn();
    expect(fireQuoteConversion("q_abc123", gtag)).toBe(true);
    expect(fireQuoteConversion("q_abc123", gtag)).toBe(false); // re-render / retry / bfcache
    expect(gtag).toHaveBeenCalledTimes(1);
    expect(gtag).toHaveBeenCalledWith("event", "conversion", { send_to: "AW-123456789/AbCdEf", transaction_id: "q_abc123" });
    expect(fireQuoteConversion("q_def456", gtag)).toBe(true); // genuinely new lead
    expect(gtag).toHaveBeenCalledTimes(2);
  });

  it("Meta Lead fires once with only an event ID, independently of Google", async () => {
    vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "1234567890");
    const { fireMetaLead, fireQuoteConversion } = await import("@/lib/conversion-client");
    const fbq = vi.fn();
    const gtag = vi.fn();
    expect(fireQuoteConversion("q_both", gtag)).toBe(true);
    expect(fireMetaLead("q_both", fbq)).toBe(true); // Google having fired doesn't block Meta
    expect(fireMetaLead("q_both", fbq)).toBe(false);
    expect(fbq).toHaveBeenCalledTimes(1);
    expect(fbq).toHaveBeenCalledWith("track", "Lead", {}, { eventID: "q_both" });
    expect(fireMetaLead("", fbq)).toBe(false); // duplicate submissions get no id
    nav.globalPrivacyControl = true;
    expect(fireMetaLead("q_gpc_meta", fbq)).toBe(false);
    nav.globalPrivacyControl = false;
    vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "");
    expect(fireMetaLead("q_no_pixel", fbq)).toBe(false);
    expect(fbq).toHaveBeenCalledTimes(1);
  });

  it("does nothing when unconfigured, without an id, or when the visitor opted out", async () => {
    const { fireQuoteConversion } = await import("@/lib/conversion-client");
    const gtag = vi.fn();
    expect(fireQuoteConversion("", gtag)).toBe(false); // duplicate submissions get no transaction id
    nav.globalPrivacyControl = true;
    expect(fireQuoteConversion("q_gpc", gtag)).toBe(false);
    nav.globalPrivacyControl = false;
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_ADS_CONVERSION_LABEL", "");
    expect(fireQuoteConversion("q_unconfigured", gtag)).toBe(false);
    expect(gtag).not.toHaveBeenCalled();
  });
});
