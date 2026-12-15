"use client";

import Script from "next/script";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

const PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID;
const VALID_ID = !!PIXEL_ID && /^\d{5,20}$/.test(PIXEL_ID);
const HONOR_GPC = process.env.NEXT_PUBLIC_HONOR_GPC !== "false";

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
  }
}

/** Staff pages never load or fire the pixel. */
export function isSensitivePath(pathname: string | null): boolean {
  return !!pathname && /^\/(dashboard|staff|api)(\/|$)/.test(pathname);
}

// Privacy rules (same as the Google tag):
// - No advanced matching: `init` is called without user data.
// - autoConfig is off, so the pixel doesn't collect button text or page metadata automatically.
// - Browsers sending Global Privacy Control don't load the pixel at all.
// The only conversion is a `Lead` event with an opaque event ID (see lib/conversion-client.ts).
export function MetaPixel() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const sensitive = isSensitivePath(pathname);
  const firstView = useRef(true);

  // The init script sends the first PageView; this tracks later client-side navigations.
  useEffect(() => {
    if (firstView.current) {
      firstView.current = false;
      return;
    }
    if (!VALID_ID || sensitive || typeof window.fbq !== "function") return;
    window.fbq("track", "PageView");
  }, [pathname, searchParams, sensitive]);

  if (!VALID_ID || sensitive) return null;

  return (
    <>
      <Script id="meta-pixel" strategy="afterInteractive">
        {`
          if (!(${HONOR_GPC} && navigator.globalPrivacyControl === true)) {
            !function(f,b,e,v,n,t,s)
            {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
            n.callMethod.apply(n,arguments):n.queue.push(arguments)};
            if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
            n.queue=[];t=b.createElement(e);t.async=!0;
            t.src=v;s=b.getElementsByTagName(e)[0];
            s.parentNode.insertBefore(t,s)}(window, document,'script',
            'https://connect.facebook.net/en_US/fbevents.js');
            fbq('set', 'autoConfig', false, '${PIXEL_ID}');
            fbq('init', '${PIXEL_ID}');
            fbq('track', 'PageView');
          }
        `}
      </Script>
      <noscript>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          height="1"
          width="1"
          style={{ display: "none" }}
          src={`https://www.facebook.com/tr?id=${PIXEL_ID}&ev=PageView&noscript=1`}
          alt=""
        />
      </noscript>
    </>
  );
}
