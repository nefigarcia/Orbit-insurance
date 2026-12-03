import type { LeadStatus } from "@prisma/client";
import { STATUS_LABELS } from "@/lib/lead-status";
import { PRODUCT_LABELS, type ProductCode } from "@/lib/products";

const STATUS_STYLES: Record<LeadStatus, string> = {
  NEW: "bg-blue-100 text-blue-900",
  CONTACTED: "bg-indigo-100 text-indigo-900",
  QUALIFIED: "bg-violet-100 text-violet-900",
  QUOTED: "bg-amber-100 text-amber-900",
  APPLICATION_SUBMITTED: "bg-amber-100 text-amber-900",
  BOUND: "bg-green-100 text-green-900",
  POLICY_ISSUED: "bg-green-100 text-green-900",
  LOST: "bg-slate-200 text-slate-700",
};

export function StatusBadge({ status }: { status: LeadStatus }) {
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLES[status]}`}>
      {STATUS_LABELS[status]}
    </span>
  );
}

export function ProductBadge({ product, alsoLife }: { product: ProductCode; alsoLife?: boolean }) {
  const bundle = product === "HOME_AUTO";
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span
        className={`inline-block rounded px-2 py-0.5 text-xs font-bold ${
          bundle ? "bg-accent text-white" : "bg-slate-100 text-slate-800 ring-1 ring-slate-300"
        }`}
      >
        {PRODUCT_LABELS[product]}
      </span>
      {alsoLife ? (
        <span className="inline-block rounded bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
          + Life interest
        </span>
      ) : null}
    </span>
  );
}

export function fmtDateTime(d: Date | null | undefined, timeZone: string): string {
  if (!d) return "—";
  return d.toLocaleString("en-US", { timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
