import type { Metadata } from "next";
import { getAgencyConfig } from "@/lib/config";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";

export const metadata: Metadata = { title: "Privacy notice" };

// Default notice describing what this site actually collects. Replace with agency-approved text,
// or point AGENCY_PRIVACY_URL at the agency's existing privacy policy.
export default function PrivacyPage() {
  const agency = getAgencyConfig();
  return (
    <>
      <SiteHeader agency={agency} />
      <main id="main" className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="text-3xl font-bold text-brand-dark">Privacy notice</h1>
        <div className="mt-6 space-y-4 text-slate-700">
          <p>
            This page explains how {agency.name} handles the information you submit through our quote request forms.
          </p>
          <h2 className="text-xl font-semibold text-slate-900">What we collect</h2>
          <p>
            Your name, phone number, optional email address, ZIP code, the coverage you’re interested in, your preferred
            callback time, and your confirmation that the home, vehicle, business, or (for life insurance) your residence is in
            Utah. We also record how you found us, such as the advertising campaign or search engine. We don’t collect Social
            Security numbers, tax IDs, dates of birth, license numbers, VINs, health information, or payment details on this site.
          </p>
          <h2 className="text-xl font-semibold text-slate-900">How we use it</h2>
          <p>
            We use your information to contact you about your request, prepare a quote with you, and measure which of our
            advertising brings in requests. We don’t sell your information. Advertising measurement doesn’t include your name,
            phone number, email, or form answers.
          </p>
          <h2 className="text-xl font-semibold text-slate-900">Your choices</h2>
          <p>
            You can ask us to stop contacting you, or ask what information we hold about you, by calling{" "}
            {agency.phoneDisplay ?? "our office"} during office hours ({agency.officeHoursText}). If your browser sends a
            Global Privacy Control signal, we don’t store advertising click identifiers.
          </p>
        </div>
      </main>
      <SiteFooter agency={agency} />
    </>
  );
}
