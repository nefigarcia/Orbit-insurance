import { NextResponse, after, type NextRequest } from "next/server";
import { prepareLead, saveLead, type SubmitResult } from "@/lib/leads";
import { hitRateLimit } from "@/lib/rate-limit";
import { clientIp, hashIp } from "@/lib/security";
import { processNotificationJob } from "@/lib/notifications";
import { runDueJobs } from "@/lib/jobs";
import { log, safeErrorMessage } from "@/lib/log";

export const dynamic = "force-dynamic";

const LIMIT = Number(process.env.LEAD_RATE_LIMIT ?? 6);
const WINDOW_SECONDS = 10 * 60;

export async function POST(req: NextRequest) {
  if (!req.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ ok: false, message: "Unsupported request." }, { status: 415 });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
  }

  try {
    const prepared = prepareLead(body);
    let result: SubmitResult;
    if (prepared.kind === "ready") {
      const limited = await hitRateLimit("lead-submit", clientIp(req.headers), LIMIT, WINDOW_SECONDS);
      if (!limited.ok) {
        return NextResponse.json(
          { ok: false, message: "Too many requests from this device. Please call our office or try again later." },
          { status: 429 }
        );
      }
      result = await saveLead(prepared.input, { ipHash: hashIp(req.headers), now: new Date() });
    } else {
      result = prepared;
    }
    switch (result.kind) {
      case "invalid":
        return NextResponse.json({ ok: false, message: result.message, fieldErrors: result.fieldErrors }, { status: 422 });
      case "ineligible":
        return NextResponse.json(
          { ok: false, outOfState: true, message: result.message, fieldErrors: { [result.field]: result.message } },
          { status: 422 }
        );
      case "stale_form":
        return NextResponse.json({ ok: false, message: result.message, staleForm: true }, { status: 409 });
      case "spam":
        // Indistinguishable from success to the bot; nothing saved, no conversion.
        return NextResponse.json({ ok: true, reference: null, conversion: null, callbackWindowLabel: null });
      case "created":
      case "duplicate": {
        if (result.notificationJobId) {
          const jobId = result.notificationJobId;
          // Immediate alert attempt after the response; the cron runner retries on failure.
          after(async () => {
            try {
              await processNotificationJob(jobId);
              // Also retries any earlier failed alerts and due AI calls (helps on plans with infrequent cron).
              await runDueJobs();
            } catch (err) {
              log.error("lead.after_jobs_error", { leadId: result.leadId, error: safeErrorMessage(err) });
            }
          });
        }
        return NextResponse.json({
          ok: true,
          duplicate: result.kind === "duplicate",
          reference: result.reference,
          callbackWindow: result.callbackWindow,
          callbackWindowLabel: result.callbackWindowLabel,
          conversion: result.conversionId ? { transactionId: result.conversionId } : null,
        });
      }
    }
  } catch (err) {
    log.error("lead.submit_error", { error: safeErrorMessage(err) });
    return NextResponse.json(
      { ok: false, message: "We couldn’t save your request just now. Please try again, or call our office." },
      { status: 500 }
    );
  }
}
