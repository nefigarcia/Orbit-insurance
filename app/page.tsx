import Link from "next/link";
import { getAgencyConfig } from "@/lib/config";
import { PRODUCT_PAGES, QUOTE_SLUGS } from "@/lib/products";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { CallAgencyButton } from "@/components/call-agency-button";

const CARD_COPY: Record<string, string> = {
  "home-auto": "Compare a bundled Farmers quote for your home and vehicles with what you pay today.",
  auto: "Review liability limits, deductibles, and price on your vehicles with a local agent.",
  home: "Review dwelling coverage, liability, and deductibles for your Utah home.",
  life: "Talk through coverage options for your family with a licensed agent.",
  business: "Review liability, property, and commercial auto coverage for your Utah business.",
};

export default function HomePage() {
  const agency = getAgencyConfig();
  return (
    <>
      <SiteHeader agency={agency} />
      <main id="main">
        <section className="bg-brand text-white">
          <div className="mx-auto max-w-6xl px-4 py-12 sm:py-16">
            <p className="text-sm font-semibold uppercase tracking-wide text-blue-100">Local agent · Utah</p>
            <h1 className="mt-2 max-w-3xl text-3xl font-bold leading-tight sm:text-5xl">
              Insurance help from a Utah agent you can actually call
            </h1>
            <p className="mt-4 max-w-2xl text-lg text-blue-50">
              {agency.agentName} and team help Utah families and businesses compare Farmers home, auto, life, and business
              insurance options.
              Choose what you’d like a quote on, and we’ll call you at a time that works for you.
            </p>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <Link
                href="/quote/home-auto"
                className="inline-flex min-h-12 items-center justify-center rounded-lg bg-accent px-6 py-3 text-lg font-bold text-white shadow hover:bg-accent-dark focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                Request a Home &amp; Auto Quote
              </Link>
              <CallAgencyButton
                phoneE164={agency.phoneE164}
                phoneDisplay={agency.phoneDisplay}
                officeHoursSpec={agency.officeHoursSpec}
                timeZone={agency.timeZone}
              />
            </div>
          </div>
        </section>

        <section aria-labelledby="choose" className="mx-auto max-w-6xl px-4 py-10">
          <h2 id="choose" className="text-2xl font-bold text-brand-dark">
            What would you like a quote on?
          </h2>
          <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {QUOTE_SLUGS.map((slug) => {
              const p = PRODUCT_PAGES[slug];
              return (
                <li key={slug}>
                  <Link
                    href={`/quote/${slug}`}
                    className="flex h-full flex-col rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 transition hover:shadow-md hover:ring-brand focus-visible:outline-3 focus-visible:outline-accent"
                  >
                    <span className="text-lg font-bold text-brand-dark">{p.label}</span>
                    <span className="mt-2 flex-1 text-sm text-slate-700">{CARD_COPY[slug]}</span>
                    <span className="mt-4 text-sm font-semibold text-accent">
                      {slug === "life" ? "Talk with an agent →" : "Request a quote →"}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-labelledby="how" className="mx-auto max-w-6xl px-4">
          <h2 id="how" className="text-2xl font-bold text-brand-dark">
            How it works
          </h2>
          <ol className="mt-4 grid gap-4 sm:grid-cols-3">
            {[
              "Tell us what you’d like quoted and when to call. It takes about a minute.",
              "A licensed agent from our Utah office calls during your preferred window.",
              "We review price, coverage limits, and deductibles with you. There’s no obligation.",
            ].map((step, i) => (
              <li key={i} className="rounded-2xl bg-white p-5 ring-1 ring-slate-200">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-50 font-bold text-brand">
                  {i + 1}
                </span>
                <p className="mt-3 text-slate-700">{step}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>
      <SiteFooter agency={agency} />
    </>
  );
}
