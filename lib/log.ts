// Structured logging that only accepts non-identifying fields.
// Never pass names, phone numbers, emails, ZIPs, free-text answers, or connection strings.

type SafeValue = string | number | boolean | null | undefined;
type SafeFields = Record<string, SafeValue>;

const BLOCKED_KEYS = /name|phone|email|zip|address|password|secret|token|url|note/i;

function scrub(fields: SafeFields): SafeFields {
  const out: SafeFields = {};
  for (const [k, v] of Object.entries(fields)) {
    if (BLOCKED_KEYS.test(k) && k !== "provider") {
      out[k] = "[redacted]";
    } else if (typeof v === "string") {
      out[k] = v
        .slice(0, 200)
        .replace(/[^\s@]+@[^\s@]+/g, "[redacted-email]")
        .replace(/\+?\d[\d\s().-]{8,}\d/g, "[redacted-number]");
    } else {
      out[k] = v;
    }
  }
  return out;
}

function emit(level: "info" | "warn" | "error", event: string, fields: SafeFields = {}) {
  if (process.env.ORBIT_SILENT_LOGS === "1") return;
  const line = JSON.stringify({ level, event, ...scrub(fields), at: new Date().toISOString() });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const log = {
  info: (event: string, fields?: SafeFields) => emit("info", event, fields),
  warn: (event: string, fields?: SafeFields) => emit("warn", event, fields),
  error: (event: string, fields?: SafeFields) => emit("error", event, fields),
};

/** Reduces an unknown error to a short, PII-scrubbed message suitable for logs and job rows. */
export function safeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  return (scrub({ m: raw }).m as string).slice(0, 480);
}
