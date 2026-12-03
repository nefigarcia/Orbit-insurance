import { processDueNotifications } from "./notifications";
import { processDueAiCalls } from "./ai-calls";
import { purgeExpiredRateLimits } from "./rate-limit";
import { log, safeErrorMessage } from "./log";

/** Runs every background job type once. Safe to call concurrently (jobs are claimed atomically). */
export async function runDueJobs(): Promise<Record<string, unknown>> {
  const summary: Record<string, unknown> = {};
  try {
    summary.notifications = await processDueNotifications();
  } catch (err) {
    summary.notifications = "error";
    log.error("jobs.notifications_error", { error: safeErrorMessage(err) });
  }
  try {
    summary.aiCalls = await processDueAiCalls();
  } catch (err) {
    summary.aiCalls = "error";
    log.error("jobs.ai_calls_error", { error: safeErrorMessage(err) });
  }
  try {
    summary.rateLimitPurged = await purgeExpiredRateLimits();
  } catch (err) {
    log.warn("jobs.rate_limit_purge_error", { error: safeErrorMessage(err) });
  }
  return summary;
}
