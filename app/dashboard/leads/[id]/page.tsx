import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/staff-auth";
import { getLeadDetail } from "@/lib/dashboard";
import { callbackWindowLabel, getAgencyConfig } from "@/lib/config";
import { formatUsPhone } from "@/lib/phone";
import { tracksLifeMilestones, type ProductCode } from "@/lib/products";
import { allowedStatuses, STATUS_LABELS } from "@/lib/lead-status";
import { ProductBadge, StatusBadge, fmtDateTime } from "@/components/dashboard-ui";
import {
  changeStatusAction,
  lifeMilestoneAction,
  logCallAttemptAction,
  retryNotificationAction,
  revokeConsentAction,
} from "../../actions";

export const dynamic = "force-dynamic";

const btn = "min-h-11 rounded-lg px-4 text-sm font-semibold";
const field = "mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm";

export default async function LeadDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff();
  const lead = await getLeadDetail((await params).id);
  if (!lead) notFound();
  const tz = getAgencyConfig().timeZone;
  const product = lead.product as ProductCode;
  const lifeTracked = tracksLifeMilestones({ product, alsoLifeInterest: lead.alsoLifeInterest });
  const a = lead.attribution;

  const milestones: [string, Date | null][] = [
    ["Submitted", lead.createdAt],
    ["First successful contact", lead.firstContactAt],
    ["Qualified", lead.qualifiedAt],
    ...(product !== "LIFE" ? ([["Quoted", lead.quotedAt], ["Bound", lead.boundAt]] as [string, Date | null][]) : []),
    ...(lifeTracked
      ? ([["Life application submitted", lead.applicationSubmittedAt], ["Life policy issued", lead.policyIssuedAt]] as [string, Date | null][])
      : []),
    ["Lost", lead.lostAt],
  ];

  return (
    <div className="space-y-5">
      <Link href="/dashboard" className="text-sm text-brand underline">← Back to queue</Link>

      <section className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-bold text-slate-900">{lead.fullName}</h1>
          <StatusBadge status={lead.status} />
        </div>
        <div className="mt-2"><ProductBadge product={product} alsoLife={lead.alsoLifeInterest} /></div>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-slate-500">Phone</dt>
            <dd><a className="text-lg font-semibold text-brand underline" href={`tel:${lead.phoneE164}`}>{formatUsPhone(lead.phoneE164)}</a></dd>
          </div>
          <div>
            <dt className="text-slate-500">Email</dt>
            <dd>{lead.email ? <a className="text-brand underline" href={`mailto:${lead.email}`}>{lead.email}</a> : "—"}</dd>
          </div>
          <div><dt className="text-slate-500">Requested callback</dt><dd className="font-medium">{callbackWindowLabel(lead.callbackWindow)} <span className="text-slate-500">(request, not confirmed)</span></dd></div>
          <div><dt className="text-slate-500">ZIP (Utah confirmed)</dt><dd>{lead.zip}</dd></div>
          <div><dt className="text-slate-500">Submitted</dt><dd>{fmtDateTime(lead.createdAt, tz)}</dd></div>
          <div><dt className="text-slate-500">Call attempts</dt><dd>{lead.callAttemptCount}</dd></div>
        </dl>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-bold text-slate-900">Log a call attempt</h2>
          <form action={logCallAttemptAction} className="mt-3 space-y-3">
            <input type="hidden" name="leadId" value={lead.id} />
            <label className="block text-sm font-semibold">
              Outcome
              <select name="outcome" required className={field} defaultValue="">
                <option value="" disabled>Choose…</option>
                <option value="CONNECTED">Connected (successful contact)</option>
                <option value="NO_ANSWER">No answer</option>
                <option value="LEFT_VOICEMAIL">Left voicemail</option>
                <option value="BUSY">Busy</option>
                <option value="WRONG_NUMBER">Wrong number</option>
              </select>
            </label>
            <label className="block text-sm font-semibold">
              Note <span className="font-normal text-slate-500">(optional, no SSNs/DOBs/health info)</span>
              <input name="note" maxLength={500} className={field} />
            </label>
            <button className={`${btn} bg-brand text-white`}>Save attempt</button>
          </form>
        </section>

        <section className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-bold text-slate-900">Update status</h2>
          <form action={changeStatusAction} className="mt-3 space-y-3">
            <input type="hidden" name="leadId" value={lead.id} />
            <label className="block text-sm font-semibold">
              Status
              <select name="status" defaultValue={lead.status} className={field}>
                {allowedStatuses(product).map((s) => (
                  <option key={s} value={s}>{STATUS_LABELS[s]}</option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-semibold">
              Note <span className="font-normal text-slate-500">(optional)</span>
              <input name="note" maxLength={255} className={field} />
            </label>
            <button className={`${btn} bg-brand text-white`}>Save status</button>
          </form>
          {lifeTracked && product !== "LIFE" ? (
            <div className="mt-4 border-t border-slate-200 pt-4">
              <h3 className="text-sm font-bold">Life insurance (also requested)</h3>
              <div className="mt-2 flex flex-wrap gap-2">
                {(["APPLICATION_SUBMITTED", "POLICY_ISSUED"] as const).map((m) => (
                  <form key={m} action={lifeMilestoneAction}>
                    <input type="hidden" name="leadId" value={lead.id} />
                    <input type="hidden" name="milestone" value={m} />
                    <button
                      className={`${btn} border border-brand text-brand disabled:opacity-50`}
                      disabled={m === "APPLICATION_SUBMITTED" ? !!lead.applicationSubmittedAt : !!lead.policyIssuedAt}
                    >
                      Mark {STATUS_LABELS[m]}
                    </button>
                  </form>
                ))}
              </div>
            </div>
          ) : null}
        </section>
      </div>

      <section className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
        <h2 className="font-bold text-slate-900">Milestones</h2>
        <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
          {milestones.map(([label, at]) => (
            <div key={label}>
              <dt className="text-slate-500">{label}</dt>
              <dd className={at ? "font-medium" : "text-slate-400"}>{fmtDateTime(at, tz)}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
        <h2 className="font-bold text-slate-900">History</h2>
        <ol className="mt-3 space-y-2 text-sm">
          {lead.events.map((e) => (
            <li key={e.id} className="flex flex-wrap gap-x-2 border-b border-slate-100 pb-2">
              <span className="text-slate-500">{fmtDateTime(e.createdAt, tz)}</span>
              <span className="font-medium">
                {e.type === "STATUS_CHANGE"
                  ? `${e.fromStatus ? STATUS_LABELS[e.fromStatus] : "—"} → ${e.toStatus ? STATUS_LABELS[e.toStatus] : "—"}`
                  : e.type.replace(/_/g, " ").toLowerCase()}
              </span>
              {e.detail ? <span className="text-slate-700">{e.detail}</span> : null}
              {e.staffUser ? <span className="text-slate-500">by {e.staffUser.name}</span> : null}
            </li>
          ))}
        </ol>
        {lead.callAttempts.length ? (
          <>
            <h3 className="mt-4 text-sm font-bold">Call attempts</h3>
            <ul className="mt-2 space-y-1 text-sm">
              {lead.callAttempts.map((c) => (
                <li key={c.id}>
                  {fmtDateTime(c.attemptedAt, tz)}: <strong>{c.outcome.replace(/_/g, " ").toLowerCase()}</strong>
                  {c.staffUser ? ` (${c.staffUser.name})` : ""}
                  {c.note ? `: ${c.note}` : ""}
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-bold text-slate-900">Attribution</h2>
          <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
            <dt className="text-slate-500">Source</dt><dd>{lead.source}</dd>
            <dt className="text-slate-500">Landing page</dt><dd>{a?.landingPath ?? "—"}</dd>
            <dt className="text-slate-500">Referrer</dt><dd>{a?.referrerHost ?? "—"}</dd>
            <dt className="text-slate-500">utm_source / medium</dt><dd>{a?.utmSource ?? "—"} / {a?.utmMedium ?? "—"}</dd>
            <dt className="text-slate-500">utm_campaign</dt><dd className="break-all">{a?.utmCampaign ?? "—"}</dd>
            <dt className="text-slate-500">utm_term / content</dt><dd className="break-all">{a?.utmTerm ?? "—"} / {a?.utmContent ?? "—"}</dd>
            <dt className="text-slate-500">Google click ID</dt>
            <dd>{a?.gclid || a?.gbraid || a?.wbraid ? "Captured" : a?.clickIdsPermitted === false ? "Not stored (opt-out)" : "—"}</dd>
            <dt className="text-slate-500">Conversion ID</dt><dd className="break-all font-mono text-xs">{lead.conversionId}</dd>
          </dl>
        </section>

        <section className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-bold text-slate-900">Alerts &amp; automated calls</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {lead.notifications.map((n) => (
              <li key={n.id} className="flex flex-wrap items-center gap-2">
                <span>Staff alert: <strong>{n.status.toLowerCase()}</strong> ({n.attempts} attempt{n.attempts === 1 ? "" : "s"}{n.provider ? `, ${n.provider}` : ""})</span>
                {n.status === "DEAD" || n.status === "FAILED" ? (
                  <form action={retryNotificationAction}>
                    <input type="hidden" name="jobId" value={n.id} />
                    <button className="rounded border border-brand px-2 py-1 text-xs font-semibold text-brand">Retry now</button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
          {lead.consent ? (
            <div className="mt-3 text-sm">
              <p>
                AI-callback consent: version <code>{lead.consent.consentVersion}</code>, {fmtDateTime(lead.consent.grantedAt, tz)}, for{" "}
                {formatUsPhone(lead.consent.phoneE164)}
                {lead.consent.revokedAt ? <strong className="text-red-700"> (revoked {fmtDateTime(lead.consent.revokedAt, tz)})</strong> : null}
              </p>
              {!lead.consent.revokedAt ? (
                <form action={revokeConsentAction} className="mt-2">
                  <input type="hidden" name="leadId" value={lead.id} />
                  <button className="rounded border border-red-700 px-2 py-1 text-xs font-semibold text-red-700">
                    Revoke consent &amp; never autodial this number
                  </button>
                </form>
              ) : null}
            </div>
          ) : (
            <p className="mt-3 text-sm text-slate-600">No automated-call consent. Follow up manually.</p>
          )}
          {lead.aiCalls.map((c) => (
            <p key={c.id} className="mt-2 text-sm">
              AI call: <strong>{c.status.replace(/_/g, " ").toLowerCase()}</strong>
              {c.scheduledFor ? `, scheduled ${fmtDateTime(c.scheduledFor, tz)}` : ""}
              {c.outcome ? `, outcome: ${c.outcome.replace(/_/g, " ")}` : ""}
              {c.confirmedCallbackText ? `, callback: ${c.confirmedCallbackText}` : ""}
              {c.skipReason ? ` (${c.skipReason.replace(/_/g, " ")})` : ""}
            </p>
          ))}
        </section>
      </div>
    </div>
  );
}
