import type { ProductCode } from "./products";

/** Utah ZIP codes fall within 84001–84791. */
export function isUtahZip(zip: string): boolean {
  if (!/^\d{5}$/.test(zip)) return false;
  const n = Number(zip);
  return n >= 84001 && n <= 84791;
}

export function utahQuestion(product: ProductCode): string {
  switch (product) {
    case "LIFE":
      return "I live in Utah.";
    case "AUTO":
      return "My vehicle is garaged in Utah.";
    case "HOME":
      return "The home I want to insure is in Utah.";
    case "HOME_AUTO":
      return "The home and vehicle I want to insure are in Utah.";
    case "BUSINESS":
      return "The business I want to insure is located in Utah.";
  }
}

export function zipLabel(product: ProductCode): string {
  switch (product) {
    case "LIFE":
      return "Home ZIP code";
    case "AUTO":
      return "ZIP code where the vehicle is kept";
    case "HOME":
      return "ZIP code of the home";
    case "HOME_AUTO":
      return "ZIP code of the home";
    case "BUSINESS":
      return "ZIP code of the business location";
  }
}

export function outOfStateMessage(product: ProductCode): string {
  if (product === "LIFE") {
    return "Our office can only help Utah residents with life insurance. Farmers has agents in other states. Please contact a local Farmers agent where you live.";
  }
  if (product === "BUSINESS") {
    return "Our office can only quote businesses located in Utah. Please contact a local Farmers agent in the state where your business is located.";
  }
  return "Our office can only quote homes and vehicles located in Utah. Please contact a local Farmers agent in the state where the home or vehicle is located.";
}

export type EligibilityResult =
  | { eligible: true }
  | { eligible: false; field: "zip" | "utahConfirmed"; message: string };

/** Server-authoritative eligibility check: applicant confirmation AND a Utah ZIP for the relevant location. */
export function checkUtahEligibility(input: {
  product: ProductCode;
  zip: string;
  utahConfirmed: boolean;
}): EligibilityResult {
  if (!input.utahConfirmed) {
    return { eligible: false, field: "utahConfirmed", message: outOfStateMessage(input.product) };
  }
  if (!isUtahZip(input.zip)) {
    return { eligible: false, field: "zip", message: outOfStateMessage(input.product) };
  }
  return { eligible: true };
}
