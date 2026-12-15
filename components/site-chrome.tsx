import Link from "next/link";
import type { AgencyConfig } from "@/lib/config";

export function SiteHeader({ agency }: { agency: AgencyConfig }) {
  return (
    <header className="bg-white shadow-sm">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
        <Link href="/" className="flex items-center gap-3 rounded focus-visible:outline-3 focus-visible:outline-accent">
          {agency.logoUrl ? (
            // Agency-supplied, approved asset (configurable via AGENCY_LOGO_URL).
            // eslint-disable-next-line @next/next/no-img-element
            <img src={agency.logoUrl} alt={agency.logoAlt} className="h-10 w-auto" height={40} />
          ) : null}
          <span className="leading-tight">
            <span className="block text-base font-bold text-brand-dark sm:text-lg">{agency.name}</span>
            <span className="block text-xs text-slate-600 sm:text-sm">{agency.brandLine}</span>
          </span>
        </Link>
        {agency.phoneE164 ? (
          <a
            href={`tel:${agency.phoneE164}`}
            className="hidden rounded-lg px-3 py-2 text-sm font-semibold text-brand hover:bg-brand-50 sm:inline-block"
          >
            {agency.phoneDisplay}
          </a>
        ) : null}
      </div>
    </header>
  );
}

export function SiteFooter({ agency }: { agency: AgencyConfig }) {
  return (
    <footer className="mt-16 border-t border-slate-200 bg-white">
      <div className="mx-auto max-w-6xl space-y-4 px-4 py-8 text-sm text-slate-600">
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <p className="font-semibold text-slate-900">{agency.name}</p>
            <p>{agency.brandLine}</p>
            {agency.address ? <p>{agency.address}</p> : null}
            {agency.licenseNumber ? <p>Utah license #{agency.licenseNumber}</p> : null}
          </div>
          <div>
            <p className="font-semibold text-slate-900">Office hours</p>
            <p>{agency.officeHoursText}</p>
            {agency.phoneE164 ? (
              <p>
                <a href={`tel:${agency.phoneE164}`} className="text-brand underline underline-offset-2">
                  {agency.phoneDisplay}
                </a>
              </p>
            ) : null}
          </div>
          <nav aria-label="Footer">
            <p className="font-semibold text-slate-900">Request a quote</p>
            <ul className="space-y-1">
              <li><Link className="hover:underline" href="/quote/home-auto">Home &amp; Auto</Link></li>
              <li><Link className="hover:underline" href="/quote/auto">Auto</Link></li>
              <li><Link className="hover:underline" href="/quote/home">Homeowners</Link></li>
              <li><Link className="hover:underline" href="/quote/life">Life</Link></li>
              <li><Link className="hover:underline" href="/quote/business">Business</Link></li>
              <li><a className="hover:underline" href={agency.privacyUrl}>Privacy notice</a></li>
            </ul>
          </nav>
        </div>
        <p className="text-xs leading-relaxed">{agency.disclosure}</p>
        <p className="text-xs">
          © {new Date().getFullYear()} {agency.name}.
        </p>
      </div>
    </footer>
  );
}
