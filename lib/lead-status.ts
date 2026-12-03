import type { LeadStatus, Prisma } from "@prisma/client";
import type { ProductCode } from "./products";

export const STATUS_LABELS: Record<LeadStatus, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  QUALIFIED: "Qualified",
  QUOTED: "Quoted",
  BOUND: "Bound",
  LOST: "Lost",
  APPLICATION_SUBMITTED: "Application Submitted",
  POLICY_ISSUED: "Policy Issued",
};

const PERSONAL_LINES: LeadStatus[] = ["NEW", "CONTACTED", "QUALIFIED", "QUOTED", "BOUND", "LOST"];
const LIFE: LeadStatus[] = ["NEW", "CONTACTED", "QUALIFIED", "APPLICATION_SUBMITTED", "POLICY_ISSUED", "LOST"];

export function allowedStatuses(product: ProductCode): LeadStatus[] {
  return product === "LIFE" ? LIFE : PERSONAL_LINES;
}

const PIPELINE_RANK: Record<LeadStatus, number> = {
  NEW: 0,
  CONTACTED: 1,
  QUALIFIED: 2,
  QUOTED: 3,
  APPLICATION_SUBMITTED: 3,
  BOUND: 4,
  POLICY_ISSUED: 4,
  LOST: -1,
};

/**
 * Milestone timestamps to set when a lead reaches `to`. Earlier milestones implied by a later status
 * are backfilled; existing timestamps are never overwritten so history is preserved.
 */
export function milestoneUpdates(
  lead: {
    firstContactAt: Date | null;
    qualifiedAt: Date | null;
    quotedAt: Date | null;
    boundAt: Date | null;
    lostAt: Date | null;
    applicationSubmittedAt: Date | null;
    policyIssuedAt: Date | null;
  },
  to: LeadStatus,
  now: Date
): Prisma.LeadUpdateInput {
  const data: Prisma.LeadUpdateInput = {};
  const rank = PIPELINE_RANK[to];
  if (rank >= 1 && !lead.firstContactAt) data.firstContactAt = now;
  if (rank >= 2 && !lead.qualifiedAt) data.qualifiedAt = now;
  if ((to === "QUOTED" || to === "BOUND") && !lead.quotedAt) data.quotedAt = now;
  if (to === "BOUND" && !lead.boundAt) data.boundAt = now;
  if ((to === "APPLICATION_SUBMITTED" || to === "POLICY_ISSUED") && !lead.applicationSubmittedAt) {
    data.applicationSubmittedAt = now;
  }
  if (to === "POLICY_ISSUED" && !lead.policyIssuedAt) data.policyIssuedAt = now;
  if (to === "LOST" && !lead.lostAt) data.lostAt = now;
  return data;
}
