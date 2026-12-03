import { NextResponse, type NextRequest } from "next/server";
import { runDueJobs } from "@/lib/jobs";
import { safeEqual } from "@/lib/security";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Called by Vercel Cron (Authorization: Bearer $CRON_SECRET) or any scheduler you configure.
async function handle(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const provided = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!secret || !provided || !safeEqual(provided, secret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const summary = await runDueJobs();
  return NextResponse.json({ ok: true, summary });
}

export const GET = handle;
export const POST = handle;
