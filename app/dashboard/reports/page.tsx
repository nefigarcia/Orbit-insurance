import { requireStaff } from "@/lib/staff-auth";
import { reportForPeriod, todayLocal } from "@/lib/dashboard";
import { formatCents, type SourceMetrics } from "@/lib/metrics";
import { addBaselineAction, addSpendAction, deleteBaselineAction, deleteSpendAction } from "../actions";

export const dynamic = "force-dynamic";

const field = "mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm";
const ymd = /^\d{4}-\d{2}-\d{2}$/;

function MetricsTable({ rows, caption }: { rows: SourceMetrics[]; caption: string }) {
  return (
    <div className="overflow-x-auto rounded-xl bg-white ring-1 ring-slate-200">
      <table className="min-w-full text-sm">
        <caption className="px-4 pt-3 text-left font-bold text-slate-900">{caption}</caption>
        <thead>
          <tr className="text-left text-xs uppercase text-slate-500">
            {["Source", "Requests", "Households", "Contacted", "Quoted", "Bound", "Call attempts", "Spend", "Cost / quoted", "Cost / bound"].map((h) => (
              <th key={h} scope="col" className="whitespace-nowrap px-3 py-2">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.source}-${i}`} className="border-t border-slate-100">
              <th scope="row" className="whitespace-nowrap px-3 py-2 text-left font-semibold">{r.source}</th>
              <td className="px-3 py-2">{r.requests}</td>
              <td className="px-3 py-2">{r.households}</td>
              <td className="px-3 py-2">{r.householdsContacted}</td>
              <td className="px-3 py-2">{r.householdsQuoted}</td>
              <td className="px-3 py-2">{r.householdsBound}</td>
              <td className="px-3 py-2">{r.callAttempts}</td>
              <td className="px-3 py-2">{formatCents(r.spendCents)}</td>
              <td className="px-3 py-2">{formatCents(r.costPerQuotedCents)}</td>
              <td className="px-3 py-2">{formatCents(r.costPerBoundCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireStaff();
  const sp = await searchParams;
  const today = todayLocal();
  const from = sp.from && ymd.test(sp.from) ? sp.from : `${today.slice(0, 8)}01`;
  const to = sp.to && ymd.test(sp.to) ? sp.to : today;
  const report = await reportForPeriod(from, to);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-brand-dark">Reports</h1>
        <p className="mt-1 text-sm text-slate-600">
          Requests created in the period and their progress to date. A Home &amp; Auto bundle counts once; repeat requests from the same
          phone count as one household. “Quoted” includes life applications submitted; “Bound” includes life policies issued.
        </p>
      </div>

      <form method="get" className="flex flex-wrap items-end gap-3 rounded-xl bg-white p-4 ring-1 ring-slate-200">
        <label className="text-xs font-semibold">From<input type="date" name="from" defaultValue={from} className={field} /></label>
        <label className="text-xs font-semibold">To<input type="date" name="to" defaultValue={to} className={field} /></label>
        <button className="min-h-11 rounded-lg bg-brand px-4 text-sm font-semibold text-white">Update</button>
      </form>

      <MetricsTable caption={`By source, ${from} to ${to}`} rows={[...report.rows, report.total]} />

      {report.baselines.length ? (
        <MetricsTable caption="Baselines (aggregate only, never dialed)" rows={report.baselines.map((b) => b.metrics)} />
      ) : null}

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-bold">Campaign spend</h2>
          <p className="mt-1 text-xs text-slate-600">
            Entries count toward the report when their whole period falls within the selected dates. Use the same source key shown
            in the table (for example <code>google_ads</code>).
          </p>
          <form action={addSpendAction} className="mt-3 grid grid-cols-2 gap-3">
            <label className="col-span-2 text-xs font-semibold">Source<input name="source" required defaultValue="google_ads" className={field} /></label>
            <label className="text-xs font-semibold">Period start<input type="date" name="periodStart" required defaultValue={from} className={field} /></label>
            <label className="text-xs font-semibold">Period end<input type="date" name="periodEnd" required defaultValue={to} className={field} /></label>
            <label className="text-xs font-semibold">Amount (USD)<input name="amount" inputMode="decimal" required placeholder="1250.00" className={field} /></label>
            <label className="text-xs font-semibold">Note<input name="note" maxLength={255} className={field} /></label>
            <button className="col-span-2 min-h-11 rounded-lg bg-brand text-sm font-semibold text-white">Add spend</button>
          </form>
          <ul className="mt-4 space-y-1 text-sm">
            {report.spend.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2">
                <span>
                  {s.source}: {formatCents(s.amountCents)} ({s.periodStart.toISOString().slice(0, 10)} to {s.periodEnd.toISOString().slice(0, 10)})
                </span>
                <form action={deleteSpendAction}>
                  <input type="hidden" name="id" value={s.id} />
                  <button className="text-xs text-red-700 underline">Delete</button>
                </form>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-bold">GiveawayPad baseline</h2>
          <p className="mt-1 text-xs text-slate-600">
            Enter aggregate totals only. Giveaway contacts are never imported or autodialed.
          </p>
          <form action={addBaselineAction} className="mt-3 grid grid-cols-2 gap-3">
            <label className="col-span-2 text-xs font-semibold">Label<input name="label" required defaultValue="GiveawayPad" className={field} /></label>
            <label className="text-xs font-semibold">Period start<input type="date" name="periodStart" required className={field} /></label>
            <label className="text-xs font-semibold">Period end<input type="date" name="periodEnd" required className={field} /></label>
            <label className="text-xs font-semibold">Requests / entries<input type="number" min={0} name="requests" required className={field} /></label>
            <label className="text-xs font-semibold">Contacted<input type="number" min={0} name="contacted" required className={field} /></label>
            <label className="text-xs font-semibold">Quoted<input type="number" min={0} name="quoted" required className={field} /></label>
            <label className="text-xs font-semibold">Bound<input type="number" min={0} name="bound" required className={field} /></label>
            <label className="text-xs font-semibold">Total cost (USD)<input name="cost" inputMode="decimal" className={field} /></label>
            <label className="text-xs font-semibold">Note<input name="note" maxLength={255} className={field} /></label>
            <button className="col-span-2 min-h-11 rounded-lg bg-brand text-sm font-semibold text-white">Add baseline</button>
          </form>
          <ul className="mt-4 space-y-1 text-sm">
            {report.baselines.map(({ record: b }) => (
              <li key={b.id} className="flex items-center justify-between gap-2">
                <span>{b.label} ({b.periodStart.toISOString().slice(0, 10)} to {b.periodEnd.toISOString().slice(0, 10)})</span>
                <form action={deleteBaselineAction}>
                  <input type="hidden" name="id" value={b.id} />
                  <button className="text-xs text-red-700 underline">Delete</button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
