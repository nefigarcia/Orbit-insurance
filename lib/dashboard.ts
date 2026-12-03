import type { LeadStatus, Prisma, Product } from "@prisma/client";
import { prisma } from "./db";
import { getAgencyConfig } from "./config";
import { localParts, zonedTimeToUtc } from "./hours";
import { computeSourceMetrics, baselineMetrics } from "./metrics";
import { PRODUCT_CODES } from "./products";
import { STATUS_LABELS } from "./lead-status";

export interface LeadFilters {
  source?: string;
  product?: Product;
  status?: LeadStatus;
  from?: string; // YYYY-MM-DD (agency time zone)
  to?: string; // YYYY-MM-DD inclusive
}

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export function parseFilters(sp: Record<string, string | string[] | undefined>): LeadFilters {
  const product = one(sp.product);
  const status = one(sp.status);
  const date = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
  return {
    source: one(sp.source)?.slice(0, 64) || undefined,
    product: (PRODUCT_CODES as readonly string[]).includes(product ?? "") ? (product as Product) : undefined,
    status: status && status in STATUS_LABELS ? (status as LeadStatus) : undefined,
    from: date(one(sp.from)),
    to: date(one(sp.to)),
  };
}

/** Converts YYYY-MM-DD (agency local) to the UTC instant at local midnight; `addDays` shifts the date. */
export function localDateToUtc(ymd: string, addDays = 0): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  const cal = new Date(Date.UTC(y, m - 1, d + addDays));
  return zonedTimeToUtc(cal.getUTCFullYear(), cal.getUTCMonth() + 1, cal.getUTCDate(), 0, getAgencyConfig().timeZone);
}

export function todayLocal(): string {
  const p = localParts(new Date(), getAgencyConfig().timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

export async function listLeads(f: LeadFilters, take = 200) {
  const where: Prisma.LeadWhereInput = {
    source: f.source,
    product: f.product,
    status: f.status,
    createdAt: {
      gte: f.from ? localDateToUtc(f.from) : undefined,
      lt: f.to ? localDateToUtc(f.to, 1) : undefined,
    },
  };
  const leads = await prisma.lead.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true,
      fullName: true,
      phoneE164: true,
      product: true,
      alsoLifeInterest: true,
      callbackWindow: true,
      status: true,
      source: true,
      createdAt: true,
      callAttemptCount: true,
      firstContactAt: true,
    },
  });
  // Home & Auto requests first, then everything else; newest first within each group.
  return [...leads.filter((l) => l.product === "HOME_AUTO"), ...leads.filter((l) => l.product !== "HOME_AUTO")];
}

export async function distinctSources(): Promise<string[]> {
  const rows = await prisma.lead.groupBy({ by: ["source"], orderBy: { source: "asc" } });
  return rows.map((r) => r.source);
}

export async function queueHealth() {
  const [deadNotifications, pendingNotifications] = await Promise.all([
    prisma.notificationJob.count({ where: { status: "DEAD" } }),
    prisma.notificationJob.count({ where: { status: { in: ["PENDING", "FAILED", "PROCESSING"] } } }),
  ]);
  return { deadNotifications, pendingNotifications };
}

export async function getLeadDetail(id: string) {
  return prisma.lead.findUnique({
    where: { id },
    include: {
      attribution: true,
      consent: true,
      events: { orderBy: { createdAt: "desc" }, include: { staffUser: { select: { name: true } } } },
      callAttempts: { orderBy: { attemptedAt: "desc" }, include: { staffUser: { select: { name: true } } } },
      notifications: { orderBy: { createdAt: "desc" } },
      aiCalls: { orderBy: { createdAt: "desc" } },
    },
  });
}

export async function reportForPeriod(from: string, to: string) {
  const start = localDateToUtc(from);
  const end = localDateToUtc(to, 1);
  const [leads, spend, baselines] = await Promise.all([
    prisma.lead.findMany({
      where: { createdAt: { gte: start, lt: end } },
      select: {
        source: true,
        phoneE164: true,
        firstContactAt: true,
        quotedAt: true,
        applicationSubmittedAt: true,
        boundAt: true,
        policyIssuedAt: true,
        callAttemptCount: true,
      },
    }),
    prisma.campaignSpend.findMany({
      where: { periodStart: { gte: new Date(`${from}T00:00:00Z`) }, periodEnd: { lte: new Date(`${to}T00:00:00Z`) } },
      orderBy: { periodStart: "asc" },
    }),
    prisma.giveawayBaseline.findMany({ orderBy: { periodStart: "desc" } }),
  ]);
  const metrics = computeSourceMetrics(leads, spend);
  return {
    ...metrics,
    spend,
    baselines: baselines.map((b) => ({ record: b, metrics: baselineMetrics(b) })),
  };
}
