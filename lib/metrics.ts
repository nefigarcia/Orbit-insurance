// Funnel metrics by source. Pure functions (unit-tested).
//
// Household rules:
// - One lead is one household request; a Home & Auto bundle is a single lead, so it counts once.
// - Repeat inquiries from the same phone number within a source count as one household.
// - "Quoted" = personal-lines quote delivered OR life application submitted.
// - "Bound"  = personal-lines policy bound OR life policy issued.
// - Cohort-based: leads created in the period, with their progress to date.

export interface MetricLead {
  source: string;
  phoneE164: string;
  firstContactAt: Date | null;
  quotedAt: Date | null;
  applicationSubmittedAt: Date | null;
  boundAt: Date | null;
  policyIssuedAt: Date | null;
  callAttemptCount: number;
}

export interface SourceMetrics {
  source: string;
  requests: number;
  households: number;
  householdsContacted: number;
  householdsQuoted: number;
  householdsBound: number;
  callAttempts: number;
  spendCents: number | null;
  costPerQuotedCents: number | null;
  costPerBoundCents: number | null;
}

function aggregate(source: string, leads: MetricLead[], spendCents: number | null): SourceMetrics {
  const byHousehold = new Map<string, { contacted: boolean; quoted: boolean; bound: boolean }>();
  let callAttempts = 0;
  for (const l of leads) {
    callAttempts += l.callAttemptCount;
    const h = byHousehold.get(l.phoneE164) ?? { contacted: false, quoted: false, bound: false };
    h.contacted ||= !!l.firstContactAt;
    h.quoted ||= !!(l.quotedAt || l.applicationSubmittedAt);
    h.bound ||= !!(l.boundAt || l.policyIssuedAt);
    byHousehold.set(l.phoneE164, h);
  }
  const hs = [...byHousehold.values()];
  const quoted = hs.filter((h) => h.quoted).length;
  const bound = hs.filter((h) => h.bound).length;
  return {
    source,
    requests: leads.length,
    households: hs.length,
    householdsContacted: hs.filter((h) => h.contacted).length,
    householdsQuoted: quoted,
    householdsBound: bound,
    callAttempts,
    spendCents,
    costPerQuotedCents: spendCents !== null && quoted > 0 ? Math.round(spendCents / quoted) : null,
    costPerBoundCents: spendCents !== null && bound > 0 ? Math.round(spendCents / bound) : null,
  };
}

export function computeSourceMetrics(
  leads: MetricLead[],
  spend: { source: string; amountCents: number }[]
): { rows: SourceMetrics[]; total: SourceMetrics } {
  const spendBySource = new Map<string, number>();
  for (const s of spend) spendBySource.set(s.source, (spendBySource.get(s.source) ?? 0) + s.amountCents);
  const sources = new Set([...leads.map((l) => l.source), ...spendBySource.keys()]);
  const rows = [...sources]
    .sort()
    .map((src) => aggregate(src, leads.filter((l) => l.source === src), spendBySource.get(src) ?? null));
  const totalSpend = spend.length ? spend.reduce((a, s) => a + s.amountCents, 0) : null;
  return { rows, total: aggregate("All sources", leads, totalSpend) };
}

export interface BaselineInput {
  label: string;
  requests: number;
  contacted: number;
  quoted: number;
  bound: number;
  costCents: number | null;
}

export function baselineMetrics(b: BaselineInput): SourceMetrics {
  return {
    source: b.label,
    requests: b.requests,
    households: b.requests,
    householdsContacted: b.contacted,
    householdsQuoted: b.quoted,
    householdsBound: b.bound,
    callAttempts: 0,
    spendCents: b.costCents,
    costPerQuotedCents: b.costCents !== null && b.quoted > 0 ? Math.round(b.costCents / b.quoted) : null,
    costPerBoundCents: b.costCents !== null && b.bound > 0 ? Math.round(b.costCents / b.bound) : null,
  };
}

export function formatCents(c: number | null): string {
  if (c === null) return "—";
  return (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}
