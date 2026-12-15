import { z } from "zod";
import { PRODUCT_CODES } from "./products";
import { CALLBACK_WINDOWS } from "./config";
import { normalizeUsPhone } from "./phone";

const attrString = z.string().max(500).optional().nullable();

export const attributionInputSchema = z
  .object({
    landingPath: z.string().max(500).optional().nullable(),
    referrerHost: z.string().max(255).optional().nullable(),
    utmSource: attrString,
    utmMedium: attrString,
    utmCampaign: attrString,
    utmTerm: attrString,
    utmContent: attrString,
    gclid: attrString,
    gbraid: attrString,
    wbraid: attrString,
    clickIdsPermitted: z.boolean().optional(),
    metaClick: z.boolean().optional(),
    firstSeenAt: z.string().max(40).optional().nullable(),
  })
  .partial();

export type AttributionInput = z.infer<typeof attributionInputSchema>;

/** Validates the quote request. Utah eligibility is checked separately so it can return a specific message. */
export const leadInputSchema = z.object({
  submissionKey: z.string().regex(/^[A-Za-z0-9-]{16,64}$/, "Please refresh the page and try again."),
  formToken: z.string().max(200),
  website: z.string().max(200).optional(), // honeypot: must stay empty
  name: z
    .string()
    .trim()
    .min(2, "Please enter your name.")
    .max(120, "Please shorten your name."),
  phone: z
    .string()
    .trim()
    .max(32)
    .refine((v) => normalizeUsPhone(v) !== null, "Please enter a valid 10-digit US phone number."),
  email: z
    .union([z.literal(""), z.email("Please enter a valid email address, or leave it blank.").max(254)])
    .optional(),
  zip: z.string().trim().regex(/^\d{5}$/, "Please enter a 5-digit ZIP code."),
  product: z.enum(PRODUCT_CODES, "Please choose the coverage you’re interested in."),
  landingProduct: z.enum(PRODUCT_CODES),
  alsoLifeInterest: z.boolean().optional().default(false),
  callbackWindow: z.enum(CALLBACK_WINDOWS, "Please choose a callback window."),
  utahConfirmed: z.boolean(),
  aiCallConsent: z.boolean().optional().default(false),
  aiCallConsentVersion: z.string().max(64).optional().nullable(),
  attribution: attributionInputSchema.optional().nullable(),
});

export type LeadInput = z.infer<typeof leadInputSchema>;

export function fieldErrors(error: z.ZodError): Record<string, string> {
  const flat = z.flattenError(error).fieldErrors as Record<string, string[] | undefined>;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(flat)) if (v?.[0]) out[k] = v[0];
  return out;
}
