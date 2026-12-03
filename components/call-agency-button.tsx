"use client";

import { useEffect, useState } from "react";
import { isWithinHours, parseWeeklyHours } from "@/lib/hours";

interface Props {
  phoneE164: string | null;
  phoneDisplay: string | null;
  officeHoursSpec: string;
  timeZone: string;
  variant?: "primary" | "secondary";
  label?: string;
}

/** Shows a tap-to-call button only while the office is staffed (evaluated in the agency's time zone). */
export function CallAgencyButton({ phoneE164, phoneDisplay, officeHoursSpec, timeZone, variant = "secondary", label }: Props) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!phoneE164) return;
    const hours = parseWeeklyHours(officeHoursSpec);
    const check = () => setOpen(isWithinHours(hours, new Date(), timeZone));
    check();
    const t = setInterval(check, 60_000);
    return () => clearInterval(t);
  }, [phoneE164, officeHoursSpec, timeZone]);

  if (!phoneE164 || !open) return null;
  const cls =
    variant === "primary"
      ? "bg-brand text-white hover:bg-brand-dark"
      : "border-2 border-brand text-brand hover:bg-brand-50";
  return (
    <a
      href={`tel:${phoneE164}`}
      className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-lg px-5 py-3 text-base font-semibold transition focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent ${cls}`}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor">
        <path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.46.57 3.6a1 1 0 0 1-.25 1z" />
      </svg>
      {label ?? `Call the agency${phoneDisplay ? ` · ${phoneDisplay}` : ""}`}
    </a>
  );
}
