import type { AttributionInput } from "./validation";

export interface CleanAttribution {
  landingPath: string;
  referrerHost: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmTerm: string | null;
  utmContent: string | null;
  gclid: string | null;
  gbraid: string | null;
  wbraid: string | null;
  clickIdsPermitted: boolean;
  firstSeenAt: Date | null;
}

/** Rejects values that look like they carry personal information (emails, phone numbers). */
function looksPersonal(v: string): boolean {
  return /@/.test(v) || /\d[\d\s().-]{8,}\d/.test(v);
}

function cleanText(v: string | null | undefined, max = 255): string | null {
  if (!v) return null;
  const t = v.trim().replace(/[\u0000-\u001f]/g, "");
  if (!t || looksPersonal(t)) return null;
  return t.slice(0, max);
}

function cleanClickId(v: string | null | undefined): string | null {
  if (!v) return null;
  const t = v.trim();
  return /^[A-Za-z0-9_\-.~]{10,255}$/.test(t) ? t : null;
}

function cleanPath(v: string | null | undefined): string {
  if (!v) return "/";
  // Keep only the path; query strings are captured via whitelisted UTM fields above.
  const path = v.split("?")[0].split("#")[0];
  return /^\/[A-Za-z0-9/_\-.]*$/.test(path) ? path.slice(0, 255) : "/";
}

function cleanHost(v: string | null | undefined): string | null {
  if (!v) return null;
  const t = v.trim().toLowerCase();
  return /^[a-z0-9.-]{1,253}$/.test(t) ? t : null;
}

export function sanitizeAttribution(input: AttributionInput | null | undefined): CleanAttribution {
  const a = input ?? {};
  const permitted = a.clickIdsPermitted !== false;
  const first = a.firstSeenAt ? new Date(a.firstSeenAt) : null;
  return {
    landingPath: cleanPath(a.landingPath),
    referrerHost: cleanHost(a.referrerHost),
    utmSource: cleanText(a.utmSource),
    utmMedium: cleanText(a.utmMedium),
    utmCampaign: cleanText(a.utmCampaign),
    utmTerm: cleanText(a.utmTerm),
    utmContent: cleanText(a.utmContent),
    gclid: permitted ? cleanClickId(a.gclid) : null,
    gbraid: permitted ? cleanClickId(a.gbraid) : null,
    wbraid: permitted ? cleanClickId(a.wbraid) : null,
    clickIdsPermitted: permitted,
    firstSeenAt: first && !Number.isNaN(first.getTime()) ? first : null,
  };
}

const META_SOURCES = ["facebook", "fb", "instagram", "ig", "meta"];

/**
 * Maps attribution to a reporting source key.
 * `metaClick` = the landing URL carried Meta's fbclid (used only for this, never stored).
 */
export function deriveSource(a: CleanAttribution, metaClick = false): string {
  const medium = a.utmMedium?.toLowerCase() ?? "";
  const utmSource = a.utmSource?.toLowerCase().replace(/[^a-z0-9_.-]/g, "_").slice(0, 64) ?? "";
  const paid = ["cpc", "ppc", "paid", "paidsearch", "paid_search", "sem", "paid_social", "paidsocial", "social_paid"].includes(medium);
  if (a.gclid || a.gbraid || a.wbraid) return "google_ads";
  if (utmSource === "google" && paid) return "google_ads";
  if (metaClick || (META_SOURCES.includes(utmSource) && paid)) return "meta_ads";
  if (utmSource) return paid ? `${utmSource}_paid` : utmSource;
  const ref = a.referrerHost ?? "";
  if (/(^|\.)google\./.test(ref)) return "google_organic";
  if (/(^|\.)(bing|duckduckgo|yahoo)\./.test(ref)) return "other_search";
  if (ref) return "referral";
  return "direct";
}
