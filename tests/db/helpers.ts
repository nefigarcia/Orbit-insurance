import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import { issueFormToken } from "@/lib/security";

export async function resetDatabase() {
  // Child tables first. Only ever executed against the isolated test database (see setup.ts).
  await prisma.webhookEvent.deleteMany();
  await prisma.aiCallJob.deleteMany();
  await prisma.callConsent.deleteMany();
  await prisma.phoneSuppression.deleteMany();
  await prisma.notificationJob.deleteMany();
  await prisma.callAttempt.deleteMany();
  await prisma.leadEvent.deleteMany();
  await prisma.leadAttribution.deleteMany();
  await prisma.lead.deleteMany();
  await prisma.campaignSpend.deleteMany();
  await prisma.giveawayBaseline.deleteMany();
  await prisma.rateLimitBucket.deleteMany();
  await prisma.staffUser.deleteMany();
}

let phoneSeq = 100;
/** Synthetic 555-01xx numbers (reserved for fiction). */
export function syntheticPhone(): string {
  phoneSeq++;
  return `801-555-0${String(phoneSeq).padStart(3, "0").slice(-3)}`;
}

export function leadPayload(overrides: Record<string, unknown> = {}) {
  return {
    submissionKey: randomUUID(),
    formToken: issueFormToken(Date.now() - 10_000),
    name: "Synthetic Tester",
    phone: syntheticPhone(),
    email: "synthetic.tester@example.com",
    zip: "84101",
    product: "HOME_AUTO",
    landingProduct: "HOME_AUTO",
    alsoLifeInterest: false,
    callbackWindow: "ASAP",
    utahConfirmed: true,
    attribution: {
      landingPath: "/quote/home-auto",
      utmSource: "google",
      utmMedium: "cpc",
      utmCampaign: "ut-home-auto-test",
      gclid: "EAIaIQobChMI_synthetic_click",
    },
    ...overrides,
  };
}
