// Agency and feature configuration, read from server-side environment variables.
// Public pages are statically rendered, so changes to AGENCY_* values require a redeploy.

import { formatMinutes, parseInterval, parseWeeklyHours, describeWeeklyHours, type Interval } from "./hours";
import { normalizeUsPhone, formatUsPhone } from "./phone";

export const CALLBACK_WINDOWS = ["ASAP", "MORNING", "AFTERNOON", "EVENING"] as const;
export type CallbackWindowCode = (typeof CALLBACK_WINDOWS)[number];

export interface CallbackWindowOption {
  code: CallbackWindowCode;
  label: string;
  /** Local-time interval; null means "as soon as possible during office hours". */
  interval: Interval | null;
}

export interface AgencyConfig {
  name: string;
  agentName: string;
  brandLine: string;
  phoneE164: string | null;
  phoneDisplay: string | null;
  address: string | null;
  licenseNumber: string | null;
  timeZone: string;
  officeHoursSpec: string;
  officeHoursText: string;
  logoUrl: string | null;
  logoAlt: string;
  heroImageUrl: string | null;
  heroImageAlt: string;
  privacyUrl: string;
  privacyNotice: string;
  disclosure: string;
  siteUrl: string;
  callbackWindows: CallbackWindowOption[];
}

function env(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() !== "" ? v.trim() : undefined;
}

const DEFAULT_WINDOWS: Record<CallbackWindowCode, string | null> = {
  ASAP: null,
  MORNING: "09:00-12:00",
  AFTERNOON: "12:00-17:00",
  EVENING: "17:00-19:00",
};

function windowLabel(code: CallbackWindowCode, interval: Interval | null): string {
  if (!interval) return "As soon as possible during office hours";
  const name = code.charAt(0) + code.slice(1).toLowerCase();
  return `${name} (${formatMinutes(interval[0])}–${formatMinutes(interval[1])})`;
}

export function getCallbackWindows(): CallbackWindowOption[] {
  const enabled = (env("CALLBACK_WINDOWS_ENABLED") ?? CALLBACK_WINDOWS.join(","))
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s): s is CallbackWindowCode => (CALLBACK_WINDOWS as readonly string[]).includes(s));
  return enabled.map((code) => {
    const spec = code === "ASAP" ? null : env(`CALLBACK_WINDOW_${code}`) ?? DEFAULT_WINDOWS[code];
    const interval = spec ? parseInterval(spec) : null;
    return { code, interval, label: windowLabel(code, interval) };
  });
}

export function getAgencyConfig(): AgencyConfig {
  const officeHoursSpec = env("AGENCY_OFFICE_HOURS") ?? "mon-fri 09:00-17:00";
  const phoneE164 = env("AGENCY_PHONE") ? normalizeUsPhone(env("AGENCY_PHONE")!) : null;
  return {
    name: env("AGENCY_NAME") ?? "Jace Wilcox Farmers Insurance Agency",
    agentName: env("AGENCY_AGENT_NAME") ?? "Jace Wilcox",
    brandLine: env("AGENCY_BRAND_LINE") ?? "Home · Auto · Life · Business · Utah",
    phoneE164,
    phoneDisplay: phoneE164 ? formatUsPhone(phoneE164) : null,
    address: env("AGENCY_ADDRESS") ?? null,
    licenseNumber: env("AGENCY_LICENSE_NUMBER") ?? null,
    timeZone: env("AGENCY_TIMEZONE") ?? "America/Denver",
    officeHoursSpec,
    officeHoursText:
      env("AGENCY_OFFICE_HOURS_TEXT") ?? `${describeWeeklyHours(parseWeeklyHours(officeHoursSpec))} (Mountain Time)`,
    logoUrl: env("AGENCY_LOGO_URL") ?? null,
    logoAlt: env("AGENCY_LOGO_ALT") ?? "Agency logo",
    heroImageUrl: env("AGENCY_HERO_IMAGE_URL") ?? null,
    heroImageAlt: env("AGENCY_HERO_IMAGE_ALT") ?? "",
    privacyUrl: env("AGENCY_PRIVACY_URL") ?? "/privacy",
    privacyNotice:
      env("AGENCY_PRIVACY_NOTICE") ??
      "We use the information you provide only to respond to your quote request. We don’t sell your information.",
    disclosure:
      env("AGENCY_DISCLOSURE") ??
      "Submitting this form is a request for a call from a licensed agent. It does not provide a price, bind coverage, or change any existing policy. Quotes, coverage, and discounts are subject to eligibility, underwriting, and policy terms and vary by state and individual circumstances.",
    siteUrl: (env("APP_URL") ?? "http://localhost:3000").replace(/\/$/, ""),
    callbackWindows: getCallbackWindows(),
  };
}

/** Subset safe to pass to client components. */
export interface PublicAgencyConfig {
  name: string;
  phoneE164: string | null;
  phoneDisplay: string | null;
  timeZone: string;
  officeHoursSpec: string;
  officeHoursText: string;
  privacyUrl: string;
  privacyNotice: string;
  callbackWindows: { code: CallbackWindowCode; label: string }[];
}

export function toPublicConfig(c: AgencyConfig): PublicAgencyConfig {
  return {
    name: c.name,
    phoneE164: c.phoneE164,
    phoneDisplay: c.phoneDisplay,
    timeZone: c.timeZone,
    officeHoursSpec: c.officeHoursSpec,
    officeHoursText: c.officeHoursText,
    privacyUrl: c.privacyUrl,
    privacyNotice: c.privacyNotice,
    callbackWindows: c.callbackWindows.map(({ code, label }) => ({ code, label })),
  };
}

export function callbackWindowLabel(code: string): string {
  return getCallbackWindows().find((w) => w.code === code)?.label ?? code;
}

export function getAppUrl(): string {
  return (env("APP_URL") ?? "http://localhost:3000").replace(/\/$/, "");
}

/** Secret for HMAC-ing IPs and form tokens. Falls back to AUTH_SECRET. */
export function getAppSecret(): string {
  const s = env("APP_SECRET") ?? env("AUTH_SECRET");
  if (!s) {
    if (process.env.NODE_ENV === "production") throw new Error("APP_SECRET (or AUTH_SECRET) must be set");
    return "dev-only-insecure-secret";
  }
  return s;
}
