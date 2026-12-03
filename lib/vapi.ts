// Minimal Vapi REST client. All configuration is server-side.
// Outbound AI calling is OFF unless VAPI_ENABLED=true AND every required value is configured.

import { safeEqual } from "./security";

export interface VapiConfig {
  apiKey: string;
  assistantId: string;
  phoneNumberId: string;
  webhookSecret: string;
  baseUrl: string;
  timeoutMs: number;
}

function env(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() !== "" ? v.trim() : undefined;
}

export function getVapiConfig(): VapiConfig | null {
  if (env("VAPI_ENABLED") !== "true") return null;
  const apiKey = env("VAPI_API_KEY");
  const assistantId = env("VAPI_ASSISTANT_ID");
  const phoneNumberId = env("VAPI_PHONE_NUMBER_ID");
  const webhookSecret = env("VAPI_WEBHOOK_SECRET");
  if (!apiKey || !assistantId || !phoneNumberId || !webhookSecret) return null;
  return {
    apiKey,
    assistantId,
    phoneNumberId,
    webhookSecret,
    baseUrl: (env("VAPI_BASE_URL") ?? "https://api.vapi.ai").replace(/\/$/, ""),
    timeoutMs: Number(env("VAPI_TIMEOUT_MS") ?? 10_000),
  };
}

export interface ConsentCopy {
  text: string;
  version: string;
}

/** Agency-approved consent copy. When absent, the consent control is hidden and no AI calls are made. */
export function getConsentCopy(): ConsentCopy | null {
  const text = env("VAPI_CONSENT_TEXT");
  const version = env("VAPI_CONSENT_VERSION");
  if (!text || !version) return null;
  return { text, version };
}

/** True only when calling is enabled and approved consent copy exists. */
export function aiCallingAvailable(): boolean {
  return getVapiConfig() !== null && getConsentCopy() !== null;
}

export function callingHoursSpec(): string {
  return env("VAPI_CALLING_HOURS") ?? "mon-fri 09:00-18:00";
}

// ---- REST calls ----

export class VapiError extends Error {
  /** "definitive": provider rejected the request; "ambiguous": the call may or may not have been created. */
  constructor(message: string, readonly kind: "definitive" | "ambiguous") {
    super(message);
    this.name = "VapiError";
  }
}

export interface CreateCallParams {
  aiCallJobId: string;
  leadId: string;
  customerNumber: string;
  variables: Record<string, string>;
}

export async function createVapiCall(cfg: VapiConfig, p: CreateCallParams): Promise<{ id: string; status?: string }> {
  const body = {
    assistantId: cfg.assistantId,
    phoneNumberId: cfg.phoneNumberId,
    customer: { number: p.customerNumber },
    assistantOverrides: {
      variableValues: p.variables,
      // Recordings are not retained by default.
      artifactPlan: { recordingEnabled: process.env.VAPI_RECORDING_ENABLED === "true" },
    },
    metadata: { aiCallJobId: p.aiCallJobId, leadId: p.leadId },
  };
  let res: Response;
  try {
    res = await fetch(`${cfg.baseUrl}/call`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(cfg.timeoutMs),
    });
  } catch (err) {
    // Timeout or network failure after the request may have reached Vapi.
    throw new VapiError(`Vapi request did not complete: ${(err as Error).name}`, "ambiguous");
  }
  if (res.status >= 500 || res.status === 408 || res.status === 429) {
    throw new VapiError(`Vapi responded ${res.status}`, "ambiguous");
  }
  if (!res.ok) throw new VapiError(`Vapi rejected the call (${res.status})`, "definitive");
  const json = (await res.json()) as { id?: string; status?: string };
  if (!json.id) throw new VapiError("Vapi response missing call id", "ambiguous");
  return { id: json.id, status: json.status };
}

interface VapiCallSummary {
  id: string;
  status?: string;
  metadata?: Record<string, unknown>;
}

/** Finds a call created for a given job (used to reconcile after an ambiguous failure). */
export async function findVapiCallForJob(
  cfg: VapiConfig,
  aiCallJobId: string,
  createdAfter: Date
): Promise<VapiCallSummary | null> {
  const qs = new URLSearchParams({
    createdAtGt: new Date(createdAfter.getTime() - 60_000).toISOString(),
    limit: "100",
  });
  const res = await fetch(`${cfg.baseUrl}/call?${qs}`, {
    headers: { Authorization: `Bearer ${cfg.apiKey}` },
    signal: AbortSignal.timeout(cfg.timeoutMs),
  });
  if (!res.ok) throw new Error(`Vapi list calls responded ${res.status}`);
  const json = (await res.json()) as VapiCallSummary[] | { results?: VapiCallSummary[] };
  const calls = Array.isArray(json) ? json : json.results ?? [];
  return calls.find((c) => c.metadata?.aiCallJobId === aiCallJobId) ?? null;
}

/** Vapi sends the configured server secret in X-Vapi-Secret (or as a Bearer credential). */
export function verifyVapiRequest(headers: Headers, secret: string): boolean {
  const provided =
    headers.get("x-vapi-secret") ?? headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  return provided.length > 0 && safeEqual(provided, secret);
}
