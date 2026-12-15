"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { PublicAgencyConfig } from "@/lib/config";
import { PRODUCT_LABELS, offersLifeAddOn, type ProductCode } from "@/lib/products";
import { utahQuestion, zipLabel } from "@/lib/utah";
import { getAttribution } from "@/lib/attribution-client";
import { fireLeadConversions } from "@/lib/conversion-client";
import { CallAgencyButton } from "./call-agency-button";

interface Props {
  landingProduct: ProductCode;
  cta: string;
  formTitle: string;
  agency: PublicAgencyConfig;
  /** Agency-approved AI-callback consent copy; null hides the control entirely. */
  aiConsent: { text: string; version: string } | null;
}

type Errors = Partial<Record<string, string>>;

interface Confirmation {
  reference: string | null;
  callbackWindowLabel: string | null;
}

const PRODUCT_ORDER: ProductCode[] = ["HOME_AUTO", "AUTO", "HOME", "LIFE", "BUSINESS"];

function newKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

async function fetchToken(): Promise<string | null> {
  try {
    const res = await fetch("/api/form-token", { cache: "no-store" });
    if (!res.ok) return null;
    return ((await res.json()) as { token: string }).token;
  } catch {
    return null;
  }
}

export function QuoteForm({ landingProduct, cta, formTitle, agency, aiConsent }: Props) {
  const ids = useId();
  const [product, setProduct] = useState<ProductCode>(landingProduct);
  const [callbackWindow, setCallbackWindow] = useState<string>("");
  const [errors, setErrors] = useState<Errors>({});
  const [formMessage, setFormMessage] = useState<string | null>(null);
  const [outOfState, setOutOfState] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const submissionKey = useRef<string | null>(null);
  const token = useRef<string | null>(null);
  const inFlight = useRef(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    fetchToken().then((t) => (token.current = t));
  }, []);

  useEffect(() => {
    if (confirmation) confirmRef.current?.focus();
  }, [confirmation]);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (inFlight.current) return; // ignore double-clicks
    const form = new FormData(e.currentTarget);
    const clientErrors: Errors = {};
    const get = (k: string) => String(form.get(k) ?? "").trim();
    if (get("name").length < 2) clientErrors.name = "Please enter your name.";
    if (get("phone").replace(/\D/g, "").length < 10) clientErrors.phone = "Please enter a valid 10-digit US phone number.";
    if (!/^\d{5}$/.test(get("zip"))) clientErrors.zip = "Please enter a 5-digit ZIP code.";
    if (!callbackWindow) clientErrors.callbackWindow = "Please choose a callback window.";
    if (!form.get("utahConfirmed")) clientErrors.utahConfirmed = "Please confirm the Utah location, or contact a Farmers agent in your state.";
    if (Object.keys(clientErrors).length) {
      setErrors(clientErrors);
      setFormMessage("Please check the highlighted fields.");
      setOutOfState(false);
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }

    inFlight.current = true;
    setSubmitting(true);
    setErrors({});
    setFormMessage(null);
    setOutOfState(false);
    submissionKey.current ??= newKey(); // reused on retries so the server can deduplicate
    if (!token.current) token.current = await fetchToken();

    const payload = {
      submissionKey: submissionKey.current,
      formToken: token.current ?? "",
      website: get("website"),
      name: get("name"),
      phone: get("phone"),
      email: get("email"),
      zip: get("zip"),
      product,
      landingProduct,
      alsoLifeInterest: offersLifeAddOn(product) && form.get("alsoLifeInterest") === "on",
      callbackWindow,
      utahConfirmed: form.get("utahConfirmed") === "on",
      aiCallConsent: aiConsent ? form.get("aiCallConsent") === "on" : false,
      aiCallConsentVersion: aiConsent ? aiConsent.version : null,
      attribution: getAttribution(),
    };

    let attempt = 0;
    try {
      while (true) {
        attempt++;
        let res: Response;
        try {
          res = await fetch("/api/leads", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
        } catch {
          if (attempt < 3) {
            await new Promise((r) => setTimeout(r, 800 * attempt));
            continue; // network blip: same submissionKey, server deduplicates
          }
          setFormMessage("We couldn’t reach our server. Please check your connection and try again, or call our office.");
          break;
        }
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          message?: string;
          fieldErrors?: Errors;
          outOfState?: boolean;
          staleForm?: boolean;
          reference?: string | null;
          callbackWindowLabel?: string | null;
          conversion?: { transactionId: string } | null;
        };
        if (res.ok && data.ok) {
          if (data.conversion?.transactionId) fireLeadConversions(data.conversion.transactionId);
          setConfirmation({
            reference: data.reference ?? null,
            callbackWindowLabel: data.callbackWindowLabel ?? null,
          });
          break;
        }
        if (data.staleForm && attempt < 2) {
          token.current = await fetchToken();
          payload.formToken = token.current ?? "";
          continue;
        }
        setErrors(data.fieldErrors ?? {});
        setOutOfState(Boolean(data.outOfState));
        setFormMessage(data.message ?? "Something went wrong. Please try again.");
        requestAnimationFrame(() => summaryRef.current?.focus());
        break;
      }
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  if (confirmation) {
    return (
      <div className="rounded-2xl bg-white p-6 shadow-lg ring-1 ring-slate-200 sm:p-8" aria-live="polite">
        <h2 ref={confirmRef} tabIndex={-1} className="text-2xl font-bold text-brand-dark outline-none">
          Thanks, we received your request.
        </h2>
        <p className="mt-3 text-slate-700">
          A licensed agent from {agency.name} will reach out
          {confirmation.callbackWindowLabel ? (
            <>
              {" "}during your preferred time: <strong>{confirmation.callbackWindowLabel}</strong>
            </>
          ) : null}
          .
        </p>
        <p className="mt-3 text-sm text-slate-600">
          Your callback preference is a request, not a confirmed appointment. If that time doesn’t work for our team,
          we’ll call at the next available time during office hours ({agency.officeHoursText}). No price is provided and no
          coverage starts or changes until you review and accept a quote with your agent.
        </p>
        {confirmation.reference ? (
          <p className="mt-3 text-sm text-slate-600">
            Reference: <span className="font-mono font-semibold">{confirmation.reference}</span>
          </p>
        ) : null}
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <CallAgencyButton
            phoneE164={agency.phoneE164}
            phoneDisplay={agency.phoneDisplay}
            officeHoursSpec={agency.officeHoursSpec}
            timeZone={agency.timeZone}
            variant="primary"
            label={`Prefer to talk now? Call the agency${agency.phoneDisplay ? ` · ${agency.phoneDisplay}` : ""}`}
          />
        </div>
      </div>
    );
  }

  const fid = (name: string) => `${ids}-${name}`;
  const describedBy = (name: string) => (errors[name] ? `${fid(name)}-error` : undefined);
  const fieldError = (name: string) =>
    errors[name] ? (
      <p id={`${fid(name)}-error`} className="mt-1 text-sm font-medium text-red-700">
        {errors[name]}
      </p>
    ) : null;
  const inputCls = (name: string) =>
    `mt-1 block w-full min-h-12 rounded-lg border bg-white px-3 py-2 text-base text-slate-900 shadow-sm focus:outline-none focus:ring-3 focus:ring-accent/40 ${
      errors[name] ? "border-red-600" : "border-slate-300 focus:border-brand"
    }`;

  return (
    <form
      onSubmit={onSubmit}
      method="post"
      noValidate
      className="rounded-2xl bg-white p-5 shadow-lg ring-1 ring-slate-200 sm:p-7"
      aria-labelledby={fid("title")}
    >
      <h2 id={fid("title")} className="text-xl font-bold text-brand-dark sm:text-2xl">
        {formTitle}
      </h2>
      <p className="mt-1 text-sm text-slate-600">Takes about a minute. Fields marked * are required.</p>

      <div ref={summaryRef} tabIndex={-1} aria-live="assertive" className="outline-none">
        {formMessage ? (
          <div
            role="alert"
            className={`mt-4 rounded-lg p-3 text-sm ${outOfState ? "bg-amber-50 text-amber-900 ring-1 ring-amber-300" : "bg-red-50 text-red-800 ring-1 ring-red-200"}`}
          >
            {outOfState ? <strong className="block">We can’t help with this request.</strong> : null}
            {formMessage}
          </div>
        ) : null}
      </div>

      <fieldset className="mt-5">
        <legend className="text-sm font-semibold text-slate-900">Coverage you’re interested in *</legend>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {PRODUCT_ORDER.map((p) => (
            <label
              key={p}
              className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium odd:last:col-span-2 ${
                product === p ? "border-brand bg-brand-50 text-brand-dark" : "border-slate-300 text-slate-800"
              }`}
            >
              <input
                type="radio"
                name="product"
                value={p}
                checked={product === p}
                onChange={() => setProduct(p)}
                className="h-4 w-4 accent-brand"
              />
              {PRODUCT_LABELS[p]}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-4">
        <label htmlFor={fid("name")} className="text-sm font-semibold text-slate-900">
          Full name *
        </label>
        <input id={fid("name")} name="name" autoComplete="name" required maxLength={120}
          aria-invalid={!!errors.name} aria-describedby={describedBy("name")} className={inputCls("name")} />
        {fieldError("name")}
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={fid("phone")} className="text-sm font-semibold text-slate-900">
            Phone *
          </label>
          <input id={fid("phone")} name="phone" type="tel" inputMode="tel" autoComplete="tel-national" required maxLength={20}
            aria-invalid={!!errors.phone} aria-describedby={describedBy("phone")} className={inputCls("phone")} />
          {fieldError("phone")}
        </div>
        <div>
          <label htmlFor={fid("email")} className="text-sm font-semibold text-slate-900">
            Email <span className="font-normal text-slate-500">(optional)</span>
          </label>
          <input id={fid("email")} name="email" type="email" autoComplete="email" maxLength={254}
            aria-invalid={!!errors.email} aria-describedby={describedBy("email")} className={inputCls("email")} />
          {fieldError("email")}
        </div>
      </div>

      <div className="mt-4">
        <label htmlFor={fid("zip")} className="text-sm font-semibold text-slate-900">
          {zipLabel(product)} *
        </label>
        <input id={fid("zip")} name="zip" inputMode="numeric" autoComplete="postal-code" pattern="[0-9]{5}" maxLength={5} required
          aria-invalid={!!errors.zip} aria-describedby={describedBy("zip")} className={`${inputCls("zip")} sm:max-w-40`} />
        {fieldError("zip")}
      </div>

      <div className="mt-4">
        <label className="flex items-start gap-3 text-sm text-slate-900">
          <input type="checkbox" name="utahConfirmed" required className="mt-0.5 h-5 w-5 shrink-0 accent-brand"
            aria-invalid={!!errors.utahConfirmed} aria-describedby={describedBy("utahConfirmed")} />
          <span>
            <span className="font-semibold">{utahQuestion(product)} *</span>
            <span className="block text-slate-600">Our office serves Utah only.</span>
          </span>
        </label>
        {fieldError("utahConfirmed")}
      </div>

      {offersLifeAddOn(product) ? (
        <label className="mt-4 flex items-start gap-3 text-sm text-slate-900">
          <input type="checkbox" name="alsoLifeInterest" className="mt-0.5 h-5 w-5 shrink-0 accent-brand" />
          <span>I’d also like to discuss life insurance.</span>
        </label>
      ) : null}

      <fieldset className="mt-5">
        <legend className="text-sm font-semibold text-slate-900">Best time for a callback *</legend>
        <p className="text-xs text-slate-600">Mountain Time. This is a preference. We’ll confirm when we call.</p>
        <div className="mt-2 grid gap-2" aria-describedby={describedBy("callbackWindow")}>
          {agency.callbackWindows.map((w) => (
            <label
              key={w.code}
              className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm ${
                callbackWindow === w.code ? "border-brand bg-brand-50 font-medium text-brand-dark" : "border-slate-300 text-slate-800"
              }`}
            >
              <input type="radio" name="callbackWindow" value={w.code} checked={callbackWindow === w.code}
                onChange={() => setCallbackWindow(w.code)} className="h-4 w-4 accent-brand" />
              {w.label}
            </label>
          ))}
        </div>
        {fieldError("callbackWindow")}
      </fieldset>

      {aiConsent ? (
        <div className="mt-5 rounded-lg bg-slate-50 p-3 ring-1 ring-slate-200">
          <label className="flex items-start gap-3 text-sm text-slate-800">
            <input type="checkbox" name="aiCallConsent" defaultChecked={false} className="mt-0.5 h-5 w-5 shrink-0 accent-brand" />
            <span>
              <span className="mr-1 font-semibold">Optional:</span>
              {aiConsent.text}
            </span>
          </label>
          <p className="mt-2 text-xs text-slate-600">Not required to request a quote.</p>
        </div>
      ) : null}

      {/* Honeypot for bots. Hidden from people and assistive technology. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      <p className="mt-5 text-xs leading-relaxed text-slate-600">
        {agency.privacyNotice}{" "}
        <a href={agency.privacyUrl} className="font-medium text-brand underline underline-offset-2">
          Privacy notice
        </a>
        . Please don’t enter Social Security numbers, tax IDs, birth dates, license numbers, VINs, health information, or payment
        details. Your agent will collect what’s needed directly.
      </p>

      <button
        type="submit"
        disabled={submitting}
        aria-disabled={submitting}
        className="mt-5 inline-flex min-h-13 w-full items-center justify-center rounded-lg bg-accent px-6 py-3 text-lg font-bold text-white shadow transition hover:bg-accent-dark focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-wait disabled:opacity-70"
      >
        {submitting ? "Sending…" : cta}
      </button>
      <noscript>
        <p className="mt-3 text-sm text-red-700">
          This form needs JavaScript. Please call {agency.phoneDisplay ?? "our office"} instead.
        </p>
      </noscript>
    </form>
  );
}
