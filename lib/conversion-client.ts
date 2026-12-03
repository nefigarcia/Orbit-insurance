"use client";

// Fires the Google Ads conversion exactly once per new lead.
// - The server only returns a transactionId for a newly created lead (never for duplicates).
// - The transactionId is remembered locally so a re-render or bfcache restore can't refire.
// - Google Ads also deduplicates on transaction_id.
// The event payload never contains names, phone numbers, emails, or form answers.

import { clickIdsPermitted } from "./attribution-client";

const SENT_KEY = "orbit_conv_sent_v1";

type Gtag = (...args: unknown[]) => void;

function sentIds(): string[] {
  try {
    return JSON.parse(localStorage.getItem(SENT_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
}

export function conversionAlreadySent(transactionId: string): boolean {
  return sentIds().includes(transactionId);
}

function markSent(transactionId: string) {
  try {
    localStorage.setItem(SENT_KEY, JSON.stringify([...sentIds(), transactionId].slice(-20)));
  } catch {
    /* ignore */
  }
}

export function conversionTarget(): string | null {
  const id = process.env.NEXT_PUBLIC_GOOGLE_ADS_ID;
  const label = process.env.NEXT_PUBLIC_GOOGLE_ADS_CONVERSION_LABEL;
  return id && label ? `${id}/${label}` : null;
}

/** Returns true if an event was emitted. */
export function fireQuoteConversion(transactionId: string, gtag?: Gtag): boolean {
  const sendTo = conversionTarget();
  if (!sendTo || !transactionId || conversionAlreadySent(transactionId)) return false;
  if (!clickIdsPermitted()) return false; // visitor opted out (e.g. Global Privacy Control)
  const g = gtag ?? (window as unknown as { gtag?: Gtag }).gtag;
  if (typeof g !== "function") return false;
  markSent(transactionId);
  const value = process.env.NEXT_PUBLIC_GOOGLE_ADS_CONVERSION_VALUE;
  g("event", "conversion", {
    send_to: sendTo,
    transaction_id: transactionId,
    ...(value ? { value: Number(value), currency: "USD" } : {}),
  });
  return true;
}
