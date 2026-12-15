// Product definitions and campaign-page copy. Copy avoids guaranteed savings, discount figures,
// testimonials, and any suggestion that the form returns a price or starts coverage.

export const PRODUCT_CODES = ["HOME_AUTO", "AUTO", "HOME", "LIFE", "BUSINESS"] as const;
export type ProductCode = (typeof PRODUCT_CODES)[number];

export const QUOTE_SLUGS = ["home-auto", "auto", "home", "life", "business"] as const;
export type QuoteSlug = (typeof QUOTE_SLUGS)[number];

export interface ProductPage {
  slug: QuoteSlug;
  product: ProductCode;
  label: string;
  shortLabel: string;
  metaTitle: string;
  metaDescription: string;
  headline: string;
  description: string;
  cta: string;
  formTitle: string;
  nextSteps: string[];
  note: string;
}

export const PRODUCT_LABELS: Record<ProductCode, string> = {
  HOME_AUTO: "Home & Auto bundle",
  AUTO: "Auto",
  HOME: "Homeowners",
  LIFE: "Life",
  BUSINESS: "Business",
};

export const PRODUCT_PAGES: Record<QuoteSlug, ProductPage> = {
  "home-auto": {
    slug: "home-auto",
    product: "HOME_AUTO",
    label: "Home & Auto",
    shortLabel: "Home & Auto",
    metaTitle: "Home & Auto Insurance Quote",
    metaDescription:
      "Request a Farmers home and auto insurance quote from a local Utah agent and compare it with what you pay today.",
    headline: "Could You Save on Your Home & Auto Insurance?",
    description:
      "Get a Farmers quote and compare it with what you pay today. We’ll walk through the price, coverage limits, and deductibles with you.",
    cta: "Request My Quote",
    formTitle: "Request a home & auto quote",
    nextSteps: [
      "Send your request. It takes about a minute.",
      "A licensed agent from our Utah office calls you during the window you choose.",
      "We gather the details for your home and vehicles and review your quote with you side by side with your current policy.",
    ],
    note: "Have your current declarations pages handy for the call. Please don’t upload or email them here.",
  },
  auto: {
    slug: "auto",
    product: "AUTO",
    label: "Auto",
    shortLabel: "Auto",
    metaTitle: "Auto Insurance Quote",
    metaDescription:
      "Request a Farmers auto insurance quote from a local Utah agent and review limits, deductibles, and price together.",
    headline: "Get a Farmers Auto Quote from a Local Utah Agent",
    description:
      "Tell us the best time to reach you. A licensed agent will review your current liability limits, deductibles, and price with you and prepare a Farmers quote to compare.",
    cta: "Request My Auto Quote",
    formTitle: "Request an auto quote",
    nextSteps: [
      "Send your request. It takes about a minute.",
      "A licensed agent calls you during the window you choose.",
      "We collect your driver and vehicle details on the call and walk through your quote with you.",
    ],
    note: "Driver’s license numbers, VINs, and payment details are collected later by your agent, not on this form.",
  },
  home: {
    slug: "home",
    product: "HOME",
    label: "Homeowners",
    shortLabel: "Home",
    metaTitle: "Homeowners Insurance Quote",
    metaDescription:
      "Request a Farmers homeowners insurance quote from a local Utah agent and review dwelling coverage and deductibles together.",
    headline: "Get a Farmers Homeowners Quote from a Local Utah Agent",
    description:
      "We’ll review your dwelling coverage, liability limits, and deductibles with you, then prepare a Farmers quote you can compare with your current policy.",
    cta: "Request My Home Quote",
    formTitle: "Request a homeowners quote",
    nextSteps: [
      "Send your request. It takes about a minute.",
      "A licensed agent calls you during the window you choose.",
      "We go over your home’s details and review your quote with you.",
    ],
    note: "Have your current declarations page handy for the call. Please don’t upload or email it here.",
  },
  life: {
    slug: "life",
    product: "LIFE",
    label: "Life",
    shortLabel: "Life",
    metaTitle: "Talk With a Local Agent About Life Insurance",
    metaDescription:
      "Talk with a local Utah Farmers agent about life insurance coverage for your family.",
    headline: "Talk With a Local Agent About Life Insurance for Your Family",
    description:
      "Have a no-pressure conversation with a licensed Utah agent about how much coverage your family may need and which Farmers life insurance options could fit.",
    cta: "Request a Call",
    formTitle: "Request a life insurance conversation",
    nextSteps: [
      "Send your request. It takes about a minute.",
      "A licensed agent calls you during the window you choose.",
      "We talk through your family’s goals. Any application and health questions are handled directly with your agent.",
    ],
    note: "This form doesn’t ask health questions or start an application.",
  },
  business: {
    slug: "business",
    product: "BUSINESS",
    label: "Business",
    shortLabel: "Business",
    metaTitle: "Business Insurance Quote",
    metaDescription:
      "Request a Farmers business insurance quote from a local Utah agent and review your coverage options together.",
    headline: "Get a Farmers Business Insurance Quote from a Local Utah Agent",
    description:
      "Tell us the best time to reach you. A licensed agent will learn about your business, review your current coverage with you, such as liability, property, and commercial auto, and prepare a Farmers quote to compare.",
    cta: "Request My Business Quote",
    formTitle: "Request a business insurance quote",
    nextSteps: [
      "Send your request. It takes about a minute.",
      "A licensed agent from our Utah office calls you during the window you choose.",
      "We talk through your operations and current policies, then review your quote with you.",
    ],
    note: "Tax IDs, payroll figures, loss runs, and current policy documents are collected later by your agent, not on this form.",
  },
};

export function pageForSlug(slug: string): ProductPage | null {
  return (QUOTE_SLUGS as readonly string[]).includes(slug)
    ? PRODUCT_PAGES[slug as QuoteSlug]
    : null;
}

/** Home and auto flows, where the optional life-insurance checkbox is offered. */
export function offersLifeAddOn(product: ProductCode): boolean {
  return product === "HOME_AUTO" || product === "AUTO" || product === "HOME";
}

/** Life milestones apply to life leads and to personal-lines leads that also asked about life. */
export function tracksLifeMilestones(lead: { product: ProductCode; alsoLifeInterest: boolean }): boolean {
  return lead.product === "LIFE" || lead.alsoLifeInterest;
}
