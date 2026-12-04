import type { Metadata, Viewport } from "next";
import "./globals.css";
import { getAgencyConfig } from "@/lib/config";
import { GoogleAdsTag } from "@/components/google-ads-tag";
import { AttributionCapture } from "@/components/attribution-capture";
import { Analytics } from "@vercel/analytics/next";

export function generateMetadata(): Metadata {
  const agency = getAgencyConfig();
  return {
    metadataBase: new URL(agency.siteUrl),
    title: { default: `${agency.name} | Farmers Insurance in Utah`, template: `%s | ${agency.name}` },
    description: `Request a home, auto, or life insurance quote from ${agency.agentName}, a local Farmers Insurance agent serving Utah.`,
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0b3a6e",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <GoogleAdsTag />
      </head>
      <body className="min-h-screen font-sans antialiased">
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        {children}
        <AttributionCapture />
        <Analytics />
      </body>
    </html>
  );
}
