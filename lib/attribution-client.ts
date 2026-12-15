"use client";

// Captures campaign attribution on landing and keeps it for the browser session so it survives
// navigation from "/" to a quote page. Only whitelisted, non-identifying parameters are stored.

const KEY = "orbit_attr_v1";
const PARAMS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "gbraid", "wbraid"] as const;

export interface StoredAttribution {
  landingPath: string;
  referrerHost: string | null;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmTerm?: string;
  utmContent?: string;
  gclid?: string;
  gbraid?: string;
  wbraid?: string;
  clickIdsPermitted: boolean;
  firstSeenAt: string;
  /** Landed from a Meta ad click (fbclid present). */
  metaClick?: boolean;
}

/** Honors Global Privacy Control unless explicitly disabled. */
export function clickIdsPermitted(): boolean {
  if (process.env.NEXT_PUBLIC_STORE_CLICK_IDS === "false") return false;
  if (process.env.NEXT_PUBLIC_HONOR_GPC === "false") return true;
  return !(navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl;
}

function read(): StoredAttribution | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as StoredAttribution) : null;
  } catch {
    return null;
  }
}

function write(a: StoredAttribution) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(a));
  } catch {
    /* storage unavailable — attribution falls back to the current page */
  }
}

const camel: Record<(typeof PARAMS)[number], keyof StoredAttribution> = {
  utm_source: "utmSource",
  utm_medium: "utmMedium",
  utm_campaign: "utmCampaign",
  utm_term: "utmTerm",
  utm_content: "utmContent",
  gclid: "gclid",
  gbraid: "gbraid",
  wbraid: "wbraid",
};

export function captureAttribution(): StoredAttribution {
  const url = new URL(window.location.href);
  const existing = read();
  const metaClick = !!url.searchParams.get("fbclid");
  const hasCampaign = metaClick || PARAMS.some((p) => url.searchParams.get(p));
  // A new campaign click replaces earlier attribution; plain navigation keeps it.
  if (existing && !hasCampaign) return existing;

  const permitted = clickIdsPermitted();
  let referrerHost: string | null = null;
  try {
    const ref = document.referrer ? new URL(document.referrer) : null;
    referrerHost = ref && ref.host !== window.location.host ? ref.hostname : null;
  } catch {
    referrerHost = null;
  }
  const next: StoredAttribution = {
    landingPath: url.pathname,
    referrerHost,
    clickIdsPermitted: permitted,
    firstSeenAt: new Date().toISOString(),
    ...(metaClick ? { metaClick: true } : {}), // presence only; the fbclid value is never kept
  };
  for (const p of PARAMS) {
    const v = url.searchParams.get(p);
    if (!v) continue;
    if ((p === "gclid" || p === "gbraid" || p === "wbraid") && !permitted) continue;
    (next as unknown as Record<string, string>)[camel[p]] = v.slice(0, 255);
  }
  write(next);
  return next;
}

export function getAttribution(): StoredAttribution {
  return read() ?? captureAttribution();
}
