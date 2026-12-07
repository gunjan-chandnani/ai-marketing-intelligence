/** Background job processing, kept separate so it can later run as its own service. */
import Anthropic from "@anthropic-ai/sdk";
import { AdvisorError, type Advisor } from "./ai/advisor.ts";
import { Job } from "./db/models.ts";
import { runAdvisor } from "./modules/advisor-run.ts";

const STALE_MS = 10 * 60_000;

function publicMessage(error: unknown): string {
  if (error instanceof AdvisorError) return error.message;
  if (error instanceof Anthropic.AuthenticationError) return "The Claude API key was rejected";
  if (error instanceof Anthropic.RateLimitError) return "Claude is rate limiting requests. Try again shortly";
  if (error instanceof Anthropic.APIError) return "The Claude API request failed. Try again shortly";
  return "Something went wrong while analysing the data";
}

export async function processNextJob(advisor: Advisor): Promise<boolean> {
  const job = await Job.findOneAndUpdate(
    { status: "queued" },
    { status: "running", lockedAt: new Date() },
    { sort: { createdAt: 1 }, returnDocument: "after" },
  );
  if (!job) return false;
  try {
    const result = await runAdvisor(advisor, job, job.payload ?? {});
    await Job.updateOne({ _id: job._id }, { status: "succeeded", active: false, result });
  } catch (error) {
    console.error(`Job ${job.id} failed:`, error);
    await Job.updateOne({ _id: job._id }, { status: "failed", active: false, error: publicMessage(error) });
  }
  return true;
}

export function startWorker(advisor: Advisor, intervalMs = 1000) {
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      // A job left running by a crashed process is released so the client isn't blocked.
      await Job.updateMany(
        { status: "running", lockedAt: { $lt: new Date(Date.now() - STALE_MS) } },
        { status: "failed", active: false, error: "The job was interrupted. Please run it again" },
      );
      await processNextJob(advisor);
    } catch (error) {
      console.error("Worker error:", error);
    } finally {
      busy = false;
    }
  }, intervalMs);
  return () => clearInterval(timer);
}
