import Script from "next/script";

/** Loads gtag.js only when NEXT_PUBLIC_GOOGLE_ADS_ID is configured. */
export function GoogleAdsTag() {
  const id = process.env.NEXT_PUBLIC_GOOGLE_ADS_ID;
  if (!id || !/^AW-[0-9]+$/.test(id)) return null;
  const honorGpc = process.env.NEXT_PUBLIC_HONOR_GPC !== "false";
  return (
    <>
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${id}`} strategy="afterInteractive" />
      <Script id="gtag-init" strategy="afterInteractive">
        {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
window.gtag = gtag;
var optOut = ${honorGpc ? "navigator.globalPrivacyControl === true" : "false"};
gtag('consent', 'default', {
  ad_storage: optOut ? 'denied' : 'granted',
  ad_user_data: 'denied',
  ad_personalization: 'denied',
  analytics_storage: 'denied'
});
gtag('js', new Date());
gtag('config', '${id}', { allow_enhanced_conversions: false });`}
      </Script>
    </>
  );
}
