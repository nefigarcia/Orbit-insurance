"use client";

// Fires ad-platform conversions exactly once per new lead.
// - The server only returns a transactionId for a newly created lead (never for duplicates).
// - Each platform remembers sent IDs locally so a re-render, retry, or bfcache restore can't refire.
// - Google Ads deduplicates on transaction_id; Meta deduplicates on eventID.
// Payloads never contain names, phone numbers, emails, or form answers (not even the product).

import { clickIdsPermitted } from "./attribution-client";

const GOOGLE_SENT_KEY = "orbit_conv_sent_v1";
const META_SENT_KEY = "orbit_meta_lead_sent_v1";

type Tracker = (...args: unknown[]) => void;

function sentIds(key: string): string[] {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "[]") as string[];
  } catch {
    return [];
  }
}

function markSent(key: string, transactionId: string) {
  try {
    localStorage.setItem(key, JSON.stringify([...sentIds(key), transactionId].slice(-20)));
  } catch {
    /* ignore */
  }
}

export function conversionAlreadySent(transactionId: string): boolean {
  return sentIds(GOOGLE_SENT_KEY).includes(transactionId);
}

export function conversionTarget(): string | null {
  const id = process.env.NEXT_PUBLIC_GOOGLE_ADS_ID;
  const label = process.env.NEXT_PUBLIC_GOOGLE_ADS_CONVERSION_LABEL;
  return id && label ? `${id}/${label}` : null;
}

/** Google Ads conversion. Returns true if an event was emitted. */
export function fireQuoteConversion(transactionId: string, gtag?: Tracker): boolean {
  const sendTo = conversionTarget();
  if (!sendTo || !transactionId || conversionAlreadySent(transactionId)) return false;
  if (!clickIdsPermitted()) return false; // visitor opted out (e.g. Global Privacy Control)
  const g = gtag ?? (window as unknown as { gtag?: Tracker }).gtag;
  if (typeof g !== "function") return false;
  markSent(GOOGLE_SENT_KEY, transactionId);
  const value = process.env.NEXT_PUBLIC_GOOGLE_ADS_CONVERSION_VALUE;
  g("event", "conversion", {
    send_to: sendTo,
    transaction_id: transactionId,
    ...(value ? { value: Number(value), currency: "USD" } : {}),
  });
  return true;
}

/** Meta Pixel `Lead` event. Returns true if an event was emitted. */
export function fireMetaLead(transactionId: string, fbq?: Tracker): boolean {
  if (!process.env.NEXT_PUBLIC_META_PIXEL_ID || !transactionId) return false;
  if (sentIds(META_SENT_KEY).includes(transactionId)) return false;
  if (!clickIdsPermitted()) return false;
  const f = fbq ?? (window as unknown as { fbq?: Tracker }).fbq;
  if (typeof f !== "function") return false; // pixel not loaded (unconfigured, staff page, or opted out)
  markSent(META_SENT_KEY, transactionId);
  f("track", "Lead", {}, { eventID: transactionId });
  return true;
}

/** Fires every configured platform's conversion for a newly created lead. */
export function fireLeadConversions(transactionId: string) {
  fireQuoteConversion(transactionId);
  fireMetaLead(transactionId);
}
