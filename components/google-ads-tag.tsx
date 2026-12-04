// Loads exactly one Google tag.
//   NEXT_PUBLIC_GOOGLE_TAG_ID - the tag ID shown in Google Ads setup (GTM-, GT-, AW- or G- prefix)
//   NEXT_PUBLIC_GOOGLE_ADS_ID - AW- ID; used for the conversion `send_to`, and loaded as the tag
//                               when NEXT_PUBLIC_GOOGLE_TAG_ID is not set.
// Consent defaults are pushed BEFORE the tag script is injected so they apply to the first hit.

const TAG_ID_PATTERN = /^(GTM|GT|AW|G)-[A-Z0-9]+$/;

export function resolveGoogleTagId(): string | null {
  const id = process.env.NEXT_PUBLIC_GOOGLE_TAG_ID || process.env.NEXT_PUBLIC_GOOGLE_ADS_ID || "";
  return TAG_ID_PATTERN.test(id) ? id : null;
}

export function GoogleAdsTag() {
  const id = resolveGoogleTagId();
  if (!id) return null;
  const honorGpc = process.env.NEXT_PUBLIC_HONOR_GPC !== "false";
  const isContainer = id.startsWith("GTM-");
  const src = isContainer
    ? `https://www.googletagmanager.com/gtm.js?id=${id}`
    : `https://www.googletagmanager.com/gtag/js?id=${id}`;

  const init = `window.dataLayer = window.dataLayer || [];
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
${isContainer ? "" : `gtag('config', '${id}', { allow_enhanced_conversions: false });`}
var s = document.createElement('script');
s.async = true;
s.src = '${src}';
document.head.appendChild(s);`;

  // Rendered inside <head> by the root layout, as Google's install instructions require.
  return <script id="google-tag" dangerouslySetInnerHTML={{ __html: init }} />;
}
