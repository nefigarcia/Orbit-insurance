#!/usr/bin/env node
// HTTP smoke test against a running server.
//   node scripts/smoke.mjs http://localhost:3000            -> checks that need no database
//   SMOKE_FULL=1 node scripts/smoke.mjs http://localhost:3000 -> also submits synthetic leads
//                                                            (ONLY when the server uses the test DB)

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const full = process.env.SMOKE_FULL === "1";
let failures = 0;

function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
}

async function get(path, init = {}) {
  return fetch(base + path, { redirect: "manual", ...init });
}

async function token() {
  const r = await get("/api/form-token");
  return (await r.json()).token;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function payload(overrides = {}) {
  return {
    submissionKey: crypto.randomUUID(),
    name: "Synthetic Smoke",
    phone: "801-555-0199",
    email: "",
    zip: "84101",
    product: "HOME_AUTO",
    landingProduct: "HOME_AUTO",
    alsoLifeInterest: false,
    callbackWindow: "MORNING",
    utahConfirmed: true,
    attribution: { landingPath: "/quote/home-auto", utmSource: "google", utmMedium: "cpc" },
    ...overrides,
  };
}

async function postLead(body) {
  const r = await get("/api/leads", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

const flows = {
  "/quote/home-auto": "Could You Save on Your Home &amp; Auto Insurance?",
  "/quote/auto": "Get a Farmers Auto Quote from a Local Utah Agent",
  "/quote/home": "Get a Farmers Homeowners Quote from a Local Utah Agent",
  "/quote/life": "Talk With a Local Agent About Life Insurance for Your Family",
  "/quote/business": "Get a Farmers Business Insurance Quote from a Local Utah Agent",
};

const home = await get("/");
const homeHtml = await home.text();
check("GET / is 200", home.status === 200);
check("landing page links to all five flows", Object.keys(flows).every((p) => homeHtml.includes(`href="${p}"`)));

for (const [path, headline] of Object.entries(flows)) {
  const r = await get(path);
  const html = await r.text();
  check(`GET ${path} is 200`, r.status === 200);
  check(`${path} has its headline`, html.includes(headline));
  check(`${path} form posts (no PII in URL)`, /<form[^>]*method="post"/.test(html));
  check(`${path} has Utah confirmation`, html.includes("Our office serves Utah only"));
}
check("home & auto CTA", (await (await get("/quote/home-auto")).text()).includes("Request My Quote"));
check("unknown quote slug is 404", (await get("/quote/boat")).status === 404);

for (const path of ["/dashboard", "/dashboard/reports", "/dashboard/leads/abc"]) {
  const r = await get(path);
  check(`unauthenticated ${path} redirects to sign-in`, [302, 303, 307, 308].includes(r.status) && (r.headers.get("location") ?? "").includes("/staff/sign-in"), `${r.status}`);
}
check("jobs endpoint requires CRON_SECRET", (await get("/api/jobs/run")).status === 401);
check("jobs endpoint rejects wrong secret", (await get("/api/jobs/run", { headers: { authorization: "Bearer wrong" } })).status === 401);
check(
  "Vapi webhook rejects unauthenticated requests",
  (await get("/api/webhooks/vapi", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status === 401
);

const t = await token();
await sleep(3000); // form-token minimum fill time
let r = await postLead(payload({ formToken: t, zip: "83702" }));
check("server rejects out-of-state ZIP", r.status === 422 && r.body.outOfState === true, r.body.message);
r = await postLead(payload({ formToken: t, product: "LIFE", landingProduct: "LIFE", utahConfirmed: false }));
check("server rejects unconfirmed Utah residence (life)", r.status === 422 && r.body.outOfState === true && /Utah residents/.test(r.body.message));
r = await postLead(payload({ formToken: t, phone: "12", name: "" }));
check("server returns field errors", r.status === 422 && r.body.fieldErrors?.phone && r.body.fieldErrors?.name);
r = await postLead(payload({ formToken: "1.forged" }));
check("server rejects forged form token", r.status === 409);

if (full) {
  const body = payload({ formToken: t, phone: "801-555-0177" });
  const first = await postLead(body);
  check("valid submission saved with one conversion id", first.status === 200 && first.body.conversion?.transactionId?.startsWith("q_"));
  const again = await postLead(body);
  check("duplicate submission: same reference, no conversion", again.status === 200 && again.body.duplicate === true && again.body.conversion === null && again.body.reference === first.body.reference);
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll smoke checks passed");
process.exit(failures ? 1 : 0);
