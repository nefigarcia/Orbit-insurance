import { createHmac, timingSafeEqual } from "node:crypto";
import { getAppSecret } from "./config";

export function hmacHex(value: string, purpose: string): string {
  return createHmac("sha256", `${purpose}:${getAppSecret()}`).update(value).digest("hex");
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

export function clientIp(headers: Headers): string {
  return (
    headers.get("x-real-ip")?.trim() ||
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

/** Keyed hash of the client IP; raw IPs are never stored. */
export function hashIp(headers: Headers): string {
  return hmacHex(clientIp(headers), "ip");
}

// ---- Form token: proves the form was loaded by a browser at least a few seconds ago. ----

const MIN_FILL_MS = Number(process.env.FORM_MIN_FILL_MS ?? 2500);
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function issueFormToken(now = Date.now()): string {
  const ts = String(now);
  return `${ts}.${hmacHex(ts, "form").slice(0, 32)}`;
}

export type FormTokenCheck = "ok" | "invalid" | "too_fast" | "expired";

export function checkFormToken(token: string, now = Date.now()): FormTokenCheck {
  const [ts, sig] = token.split(".");
  if (!ts || !sig || !/^\d{10,16}$/.test(ts)) return "invalid";
  if (!safeEqual(sig, hmacHex(ts, "form").slice(0, 32))) return "invalid";
  const age = now - Number(ts);
  if (age < MIN_FILL_MS) return "too_fast";
  if (age > MAX_AGE_MS) return "expired";
  return "ok";
}
