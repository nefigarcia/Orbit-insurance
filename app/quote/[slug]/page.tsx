import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getAgencyConfig, toPublicConfig } from "@/lib/config";
import { QUOTE_SLUGS, pageForSlug } from "@/lib/products";
import { aiCallingAvailable, getConsentCopy } from "@/lib/vapi";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { QuoteForm } from "@/components/quote-form";
import { CallAgencyButton } from "@/components/call-agency-button";

export const dynamicParams = false;

export function generateStaticParams() {
  return QUOTE_SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const page = pageForSlug((await params).slug);
  if (!page) return {};
  return {
    title: page.metaTitle,
    description: page.metaDescription,
    alternates: { canonical: `/quote/${page.slug}` },
  };
}

export default async function QuotePage({ params }: { params: Promise<{ slug: string }> }) {
  const page = pageForSlug((await params).slug);
  if (!page) notFound();
  const agency = getAgencyConfig();
  const consent = aiCallingAvailable() ? getConsentCopy() : null;

  return (
    <>
      <SiteHeader agency={agency} />
      <main id="main">
        <div className="bg-brand">
          <div className="mx-auto grid max-w-6xl gap-8 px-4 py-8 sm:py-12 lg:grid-cols-[1fr_minmax(0,28rem)] lg:items-start">
            <section className="text-white">
              <p className="text-sm font-semibold uppercase tracking-wide text-blue-100">
                {page.label} · Local Utah agent
              </p>
              <h1 className="mt-2 text-3xl font-bold leading-tight sm:text-4xl lg:text-5xl">{page.headline}</h1>
              <p className="mt-4 text-lg text-blue-50">{page.description}</p>
              {agency.heroImageUrl ? (
                // Agency-approved image only (AGENCY_HERO_IMAGE_URL).
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={agency.heroImageUrl}
                  alt={agency.heroImageAlt}
                  className="mt-6 hidden w-full max-w-lg rounded-2xl object-cover lg:block"
                  loading="lazy"
                />
              ) : null}
              <div className="mt-6 hidden lg:block">
                <CallAgencyButton
                  phoneE164={agency.phoneE164}
                  phoneDisplay={agency.phoneDisplay}
                  officeHoursSpec={agency.officeHoursSpec}
                  timeZone={agency.timeZone}
                  label={`Rather talk now? ${agency.phoneDisplay ?? ""}`}
                />
              </div>
            </section>
            <div id="quote-form">
              <QuoteForm
                landingProduct={page.product}
                cta={page.cta}
                formTitle={page.formTitle}
                agency={toPublicConfig(agency)}
                aiConsent={consent}
              />
            </div>
          </div>
        </div>

        <section aria-labelledby="next" className="mx-auto max-w-6xl px-4 py-10">
          <h2 id="next" className="text-2xl font-bold text-brand-dark">
            What happens next
          </h2>
          <ol className="mt-4 grid gap-4 sm:grid-cols-3">
            {page.nextSteps.map((step, i) => (
              <li key={i} className="rounded-2xl bg-white p-5 ring-1 ring-slate-200">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-50 font-bold text-brand">
                  {i + 1}
                </span>
                <p className="mt-3 text-slate-700">{step}</p>
              </li>
            ))}
          </ol>
          <p className="mt-6 rounded-lg bg-white p-4 text-sm text-slate-700 ring-1 ring-slate-200">{page.note}</p>
        </section>
      </main>
      <SiteFooter agency={agency} />
    </>
  );
}
