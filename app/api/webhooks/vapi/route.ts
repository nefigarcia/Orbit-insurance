import { NextResponse, type NextRequest } from "next/server";
import { handleVapiWebhook, type VapiWebhookMessage } from "@/lib/ai-calls";
import { verifyVapiRequest } from "@/lib/vapi";
import { log, safeErrorMessage } from "@/lib/log";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const secret = process.env.VAPI_WEBHOOK_SECRET;
  if (!secret || !verifyVapiRequest(req.headers, secret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  let body: { message?: VapiWebhookMessage };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const message = body?.message;
  if (!message || typeof message !== "object") return NextResponse.json({ received: true });

  try {
    const result = await handleVapiWebhook(message);
    return NextResponse.json({ received: true, result });
  } catch (err) {
    log.error("vapi.webhook_error", { type: message.type ?? "unknown", error: safeErrorMessage(err) });
    // 500 lets Vapi retry; processing is idempotent.
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}
