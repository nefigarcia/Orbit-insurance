import Link from "next/link";
import { after } from "next/server";
import { requireStaff } from "@/lib/staff-auth";
import { distinctSources, listLeads, parseFilters, queueHealth } from "@/lib/dashboard";
import { callbackWindowLabel, getAgencyConfig } from "@/lib/config";
import { formatUsPhone } from "@/lib/phone";
import { PRODUCT_CODES, PRODUCT_LABELS, type ProductCode } from "@/lib/products";
import { STATUS_LABELS } from "@/lib/lead-status";
import { runDueJobs } from "@/lib/jobs";
import { ProductBadge, StatusBadge, fmtDateTime } from "@/components/dashboard-ui";

export const dynamic = "force-dynamic";

export default async function LeadQueuePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireStaff();
  const filters = parseFilters(await searchParams);
  const [leads, sources, health] = await Promise.all([listLeads(filters), distinctSources(), queueHealth()]);
  const tz = getAgencyConfig().timeZone;
  // Opportunistic retry of due notification/call jobs whenever staff open the queue.
  after(() => runDueJobs().catch(() => undefined));

  const selectCls = "mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm";
  return (
    <div>
      <h1 className="text-2xl font-bold text-brand-dark">Lead queue</h1>

      {health.deadNotifications > 0 ? (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800 ring-1 ring-red-200">
          {health.deadNotifications} lead alert(s) could not be delivered. Open the lead to retry. The leads themselves are saved below.
        </p>
      ) : null}

      <form className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-white p-4 ring-1 ring-slate-200 sm:grid-cols-3 lg:grid-cols-6" method="get">
        <label className="text-xs font-semibold text-slate-700">
          Source
          <select name="source" defaultValue={filters.source ?? ""} className={selectCls}>
            <option value="">All</option>
            {sources.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-700">
          Product
          <select name="product" defaultValue={filters.product ?? ""} className={selectCls}>
            <option value="">All</option>
            {PRODUCT_CODES.map((p) => (
              <option key={p} value={p}>{PRODUCT_LABELS[p]}</option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-700">
          Status
          <select name="status" defaultValue={filters.status ?? ""} className={selectCls}>
            <option value="">All</option>
            {Object.entries(STATUS_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-700">
          From
          <input type="date" name="from" defaultValue={filters.from} className={selectCls} />
        </label>
        <label className="text-xs font-semibold text-slate-700">
          To
          <input type="date" name="to" defaultValue={filters.to} className={selectCls} />
        </label>
        <div className="flex items-end gap-2">
          <button className="min-h-11 flex-1 rounded-lg bg-brand px-3 text-sm font-semibold text-white">Filter</button>
          <Link href="/dashboard" className="flex min-h-11 items-center rounded-lg px-3 text-sm text-brand underline">Clear</Link>
        </div>
      </form>

      <p className="mt-4 text-sm text-slate-600">
        {leads.length} lead{leads.length === 1 ? "" : "s"}. Home &amp; Auto requests are listed first.
      </p>

      <ul className="mt-2 space-y-2">
        {leads.map((l) => (
          <li key={l.id}>
            <Link
              href={`/dashboard/leads/${l.id}`}
              className={`block rounded-xl bg-white p-4 ring-1 transition hover:shadow-md ${
                l.product === "HOME_AUTO" ? "border-l-4 border-accent ring-accent/30" : "ring-slate-200"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">{l.fullName}</span>
                <StatusBadge status={l.status} />
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-700">
                <ProductBadge product={l.product as ProductCode} alsoLife={l.alsoLifeInterest} />
                <span>{formatUsPhone(l.phoneE164)}</span>
                <span>Callback: {callbackWindowLabel(l.callbackWindow)}</span>
              </div>
              <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-slate-500">
                <span>{fmtDateTime(l.createdAt, tz)}</span>
                <span>Source: {l.source}</span>
                <span>Attempts: {l.callAttemptCount}</span>
                {l.firstContactAt ? <span>Reached {fmtDateTime(l.firstContactAt, tz)}</span> : null}
              </div>
            </Link>
          </li>
        ))}
        {leads.length === 0 ? <li className="rounded-xl bg-white p-6 text-center text-slate-600 ring-1 ring-slate-200">No leads match these filters.</li> : null}
      </ul>
    </div>
  );
}
