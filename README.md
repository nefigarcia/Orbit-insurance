# Jace Wilcox Farmers Insurance Agency — Quote Lead Capture

Built by Orbit DataWorks for Trent and the Jace Wilcox Farmers Insurance Agency (Utah). Turns Google Search traffic into home, auto, life, and business
insurance inquiries and measures how many become quotes and policies.

**Stack:** Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · Prisma 6 + MySQL · Auth.js (credentials, staff-only) · Vitest

## Routes

| Route | Purpose |
| --- | --- |
| `/` | Agency landing page linking to the quote flows |
| `/quote/home-auto` · `/quote/auto` · `/quote/home` · `/quote/life` · `/quote/business` | Campaign destinations (one shared page + form; statically rendered) |
| `/privacy` | Default privacy notice (replace text or set `AGENCY_PRIVACY_URL`) |
| `/staff/sign-in` | Staff sign-in (no public registration) |
| `/dashboard` | Lead queue: filters by source/product/status/date; Home & Auto listed first |
| `/dashboard/leads/[id]` | Lead detail: status, call attempts, life milestones, history, attribution, alerts, AI-call consent |
| `/dashboard/reports` | Funnel by source, campaign spend, cost per quoted/bound household, GiveawayPad baseline |
| `POST /api/leads` | Quote submission (validation → rate limit → one transaction) |
| `GET /api/form-token` | Anti-bot form token |
| `GET/POST /api/jobs/run` | Background job runner (Bearer `CRON_SECRET`) |
| `POST /api/webhooks/vapi` | Vapi webhook (secret-verified, idempotent) |

## Local startup

```bash
npm install
cp .env.example .env          # then fill in values (never commit .env)
npm run dev                   # http://localhost:3000
```

`npm run dev` / `npm start` go through `scripts/with-db-env.mjs`, which normalizes `DATABASE_URL` (percent-encodes
special characters such as `@` in the password) without printing it. Public pages work without a database; the form
submission and dashboard need one.

Other commands:

```bash
npm run typecheck && npm run lint && npm test   # unit tests, no database needed
npm run build
node scripts/smoke.mjs http://localhost:3000    # HTTP smoke checks against a running server
```

## Database (MySQL)

The connection is read from `DATABASE_URL`, or from `DB_HOST` / `DB_PORT` / `DB_USER` / `DB_PASSWORD` / `DB_NAME`
when `DATABASE_URL` is empty. Credentials are encoded on the server; they're never sent to the browser or logged.

Migrations live in `prisma/migrations/`: `*_init` creates the tables below, and `*_add_business_product` adds the `BUSINESS` product value (no data changes). The initial migration creates these tables: `leads`, `lead_attributions`, `lead_events`,
`call_attempts`, `notification_jobs`, `call_consents`, `phone_suppressions`, `ai_call_jobs`, `webhook_events`,
`staff_users`, `campaign_spend`, `giveaway_baselines`, `rate_limit_buckets`.

### 1. Verify on an isolated test database first

Create an empty schema (e.g. `orbit_insurance_test`) in hPanel → Databases, add `TEST_DATABASE_URL` to `.env`, then:

```bash
npm run db:test:migrate     # prisma migrate deploy → TEST database only (refuses if it equals DATABASE_URL)
npm run db:test:drift       # confirms the test schema matches prisma/schema.prisma
npm run test:db             # integration tests with synthetic leads (wipes and refills the TEST database)
```

### 2. Apply to production (manual, after review)

Nothing applies migrations to the production server automatically. Review `prisma/migrations/*/migration.sql`, back up the
database, then run:

```bash
npm run db:migrate:status   # shows pending migrations
npm run db:migrate:deploy   # prisma migrate deploy against DATABASE_URL
```

`migrate deploy` only applies pending migration files. It never resets data or needs a shadow database. Don't use
`prisma migrate reset`, `prisma db push --force-reset`, or `migrate dev` against production.

**Hostinger notes:** enable *Remote MySQL* for the database and allow the hosts that need access (your machine for
migrations; `%` or Vercel's egress for the app). Shared plans allow few connections. On Vercel add
`connection_limit=3` to the URL (e.g. `...?connection_limit=3`).

### 3. Create staff accounts

```bash
npm run staff:create -- --email trent@youragency.com --name "Trent" --role ADMIN
npm run staff:create -- --email trent@youragency.com --reset-password
npm run staff:create -- --email former@youragency.com --deactivate
```

The script prompts for the password (minimum 12 characters) or reads it from `STAFF_PASSWORD`. Deactivated accounts lose
access immediately because every request re-checks the account.

## Deployment (Vercel)

1. Import the repo into Vercel (Next.js preset). The build command is `npm run build` (runs `prisma generate`).
2. Add every variable from `.env.example` under Project → Settings → Environment Variables. Set `APP_URL` to the production URL,
   `NOTIFY_PROVIDER=resend`, and long random values for `AUTH_SECRET`, `APP_SECRET`, `CRON_SECRET`.
3. Background jobs (`/api/jobs/run`: retries failed alerts and runs scheduled AI calls) are triggered by:
   - **every lead submission:** the new lead's alert is sent right away, and earlier due jobs are retried;
   - **staff opening the lead queue**;
   - **Vercel Cron, once a day** (`vercel.json`, 14:00 UTC). Hobby plans only allow daily crons. Vercel sends
     `Authorization: Bearer $CRON_SECRET` automatically;
   - **GitHub Actions every ~5 minutes** (`.github/workflows/run-jobs.yml`). Add repo secrets `APP_URL` and `CRON_SECRET`.
     Any external scheduler (e.g. cron-job.org) calling `GET /api/jobs/run` with the same Bearer header works too.

   On Vercel Pro you can instead set the `vercel.json` schedule to `*/5 * * * *` and skip the GitHub workflow.
   Note that Vercel's Hobby plan terms cover non-commercial use only.
4. Apply migrations to production manually (above), then create staff accounts.
5. Public pages are static: **redeploy after changing any `AGENCY_*`, `NEXT_PUBLIC_*`, or `VAPI_CONSENT_*` value.**

## Lead handling

- **Fields:** name, phone, optional email, ZIP, coverage (preselected by page, changeable), callback window, Utah
  confirmation, optional “also discuss life” (home and auto flows only). The form tells visitors not to enter SSNs, DOBs, license
  numbers, VINs, health information, or payment details, and has no fields for them.
- **Utah eligibility** (server-side): the visitor must confirm the home/vehicle (personal lines), the business location (business), or their residence (life)
  is in Utah, and the ZIP must be a Utah ZIP (84001–84791). Phone area codes and ad targeting are never used to decide eligibility.
- **Spam:** honeypot field, signed form token with a minimum fill time, MySQL-backed rate limiting per IP.
- **Idempotency:** each form instance sends a `submissionKey`. Double-clicks and network retries return the same lead
  (unique constraint plus race handling). The same phone and product within `DUPLICATE_WINDOW_MINUTES` (default 30) count as the
  same inquiry. A different product, or the same one later, creates a new lead.
- **One transaction:** the lead, its attribution, the `CREATED` history event, a pending notification job, and (if opted in) the
  consent record and AI-call job are written together.

## Notifications

- `NOTIFY_PROVIDER=console` (default, local development): logs the job ID and lead ID only. No external calls.
- `NOTIFY_PROVIDER=resend`: sends to `NOTIFY_TO_EMAILS` from `NOTIFY_FROM_EMAIL`, a sender on a domain verified in Resend. The job ID
  is used as the `Idempotency-Key`, so a retry never sends a duplicate.
- Emails contain only the product, callback window, source, time, and a link to `/dashboard/leads/<id>` (sign-in required).
  They contain no names, phone numbers, emails, or ZIPs. Logs are structured and scrubbed the same way.
- Failures retry with backoff (1, 2, 4 … 60 min) up to `NOTIFY_MAX_ATTEMPTS` (8), then become `DEAD`. The dashboard shows a
  banner and a **Retry now** button. The lead is never lost.

## Google Ads tracking

- **Attribution:** on landing, `utm_*`, `gclid`, `gbraid`, `wbraid`, the landing path, and the referrer host are kept in
  `sessionStorage`, so they survive navigation (e.g. `/` → `/quote/auto`), then submitted with the form and saved in
  `lead_attributions`. Values that look like emails or phone numbers are dropped server-side. Click IDs aren't stored when
  the browser sends Global Privacy Control (`NEXT_PUBLIC_HONOR_GPC`), or when `NEXT_PUBLIC_STORE_CLICK_IDS=false`.
- **Source key:** `google_ads` (click ID, or `utm_source=google` + paid medium), `<utm_source>`, `google_organic`,
  `other_search`, `referral`, or `direct`.
- **Google tag:** set `NEXT_PUBLIC_GOOGLE_TAG_ID` to the tag ID from Google Ads' setup screen (e.g. `GTM-…`). The app
  injects Google's snippet on every page (one tag per page). Consent defaults are set first: ad user data and
  personalization denied, and ad storage denied for Global Privacy Control browsers. Keep *enhanced conversions* off
  for this tag in Google Ads, since the form's personal data must not be sent to Google.
- **Conversion:** set `NEXT_PUBLIC_GOOGLE_ADS_ID` (AW-…) and `NEXT_PUBLIC_GOOGLE_ADS_CONVERSION_LABEL` from the
  conversion action's event snippet (`send_to: 'AW-…/label'`). After a *new* lead is
  saved, the browser fires `conversion` with `transaction_id` = the lead's opaque `conversionId`, with no PII. Duplicates
  receive no transaction ID. Reloads show the empty form, because the confirmation lives in component state rather than a URL. Sent IDs are also
  remembered in `localStorage`. Google Ads dedupes on `transaction_id` too. Enhanced conversions are off.
- **Meta Pixel:** set `NEXT_PUBLIC_META_PIXEL_ID`. The pixel loads on public pages only (never `/dashboard`, `/staff`, `/api`)
  and is skipped for browsers sending Global Privacy Control. It's initialized without user data and with
  `autoConfig` off. After a *new* lead, it fires a standard `Lead` event whose `eventID` is the same opaque `conversionId`
  (ready for Conversions API deduplication later). No product, form answers, or contact details are sent, and duplicates
  never fire. In Events Manager, keep **Automatic advanced matching off**. Visits with `fbclid`, or `utm_source`
  facebook/instagram/meta with a paid medium (e.g. `paid_social`), are reported as source `meta_ads`. Only the fact that an
  `fbclid` was present is used; its value isn't stored.
- **Future Data Manager / offline conversions:** each lead stores `gclid`/`gbraid`/`wbraid`, the `conversionId`, source,
  and milestone timestamps (`firstContactAt`, `quotedAt`, `boundAt`, `applicationSubmittedAt`, `policyIssuedAt`). That's
  enough to upload qualified/quoted/bound conversions later. Nothing is uploaded in this release.

## Reporting

Cohort-based: leads created in the selected period and their progress to date. A Home & Auto bundle is one lead, so it
counts once. Repeat inquiries from the same phone count as one household. *Quoted* includes life applications submitted;
*Bound* includes life policies issued. Enter spend per source and period (use the same source key, e.g. `google_ads`). A spend
entry counts when its whole period falls within the report dates. The GiveawayPad baseline is aggregate numbers only:
no contacts are imported and nothing is dialed.

## Optional Vapi AI callback (disabled by default)

The default workflow sends the alert and leaves follow-up to Trent's team. The AI flow follows the Orbit audit pattern
(save lead → queue call → minimal variables → authenticated webhook), with extra safety checks:

- The consent checkbox appears only when `VAPI_ENABLED=true`, all Vapi values are set, and `VAPI_CONSENT_TEXT` and
  `VAPI_CONSENT_VERSION` hold agency-approved copy. It's optional and unchecked, and the quote request works without it.
  The exact text, version, timestamp, and authorized phone number are stored in `call_consents`.
- Calls are scheduled at the first time inside both the selected callback window and `VAPI_CALLING_HOURS`. If no such
  time exists (e.g. an evening window outside calling hours), the job becomes `LEFT_FOR_AGENT`.
- Right before dialing, the worker rechecks the feature flag, consent and revocation, the suppression list, GiveawayPad source,
  whether staff have already engaged the lead, and calling hours. It reschedules or skips as needed.
- Variables passed: first name, agency name, product label, callback window label, agency phone. No email, ZIP, or other answers.
  Recording is disabled per call (`artifactPlan.recordingEnabled=false`). Transcripts and summaries are never stored.
- If the create-call request times out or gets a 5xx, the job goes to `RECONCILING`. The worker lists recent Vapi calls and matches on
  `metadata.aiCallJobId` before ever dialing again (max 2 attempts), so the customer never gets duplicate calls.
- The webhook verifies `X-Vapi-Secret` (or `Authorization: Bearer`) with a constant-time comparison. Events are deduplicated in
  `webhook_events`, and late status events never regress a completed call. `analysis.structuredData.outcome`
  (`callback_confirmed`, `transferred_to_agency`, `declined`, `not_reached`, `voicemail`, `opted_out`) and `callbackTime`
  are stored. `opted_out` revokes consent and suppresses the number. Staff can also revoke from the lead page.

**To enable after the agency approves it:**

1. Configure the existing Vapi assistant. Scope: confirm a callback time or transfer to the agency. No quotes, advice, or
   applications. Add a structured-data schema with `outcome` (enum above) and `callbackTime` (string), and turn recording off.
2. Set the server URL to `https://<domain>/api/webhooks/vapi` with a server secret, and put the same value in `VAPI_WEBHOOK_SECRET`.
3. Set `VAPI_API_KEY`, `VAPI_ASSISTANT_ID`, `VAPI_PHONE_NUMBER_ID`, `VAPI_CALLING_HOURS`, `VAPI_CONSENT_TEXT`,
   `VAPI_CONSENT_VERSION`, then `VAPI_ENABLED=true`, and **redeploy**.
4. Test with a staff-owned phone number before announcing it.

## Activation checklist (deliberately left manual)

- [ ] Rotate the MySQL password if it was ever exposed. Update `.env` and Vercel.
- [ ] Apply migrations to production: `npm run db:migrate:deploy`.
- [ ] Create staff accounts.
- [ ] Configure Resend and switch `NOTIFY_PROVIDER=resend`.
- [ ] Supply agency phone, hours, license number, approved logo/hero URLs, privacy URL, disclosure text.
- [ ] Create the Google Ads conversion action, set the `NEXT_PUBLIC_GOOGLE_ADS_*` values, redeploy, verify with Tag Assistant, and
      only then publish ads pointing to `/quote/*`.
- [ ] (Optional) Enable Vapi as described above.
