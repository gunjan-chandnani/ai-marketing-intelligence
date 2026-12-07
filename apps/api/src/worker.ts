/** Background job processing, kept separate so it can later run as its own service. */
import Anthropic from "@anthropic-ai/sdk";
import { AiError, type Generator } from "./ai/claude.ts";
import { Job } from "./db/models.ts";
import { runAdvisor } from "./modules/advisor-run.ts";
import { runPersonas } from "./modules/personas.ts";
import { runReport } from "./modules/reports.ts";

const STALE_MS = 10 * 60_000;

const HANDLERS = { advisor: runAdvisor, personas: runPersonas, report: runReport };

function publicMessage(error: unknown): string {
  if (error instanceof AiError) return error.message;
  if (error instanceof Anthropic.AuthenticationError) return "The Claude API key was rejected";
  if (error instanceof Anthropic.PermissionDeniedError) return "The Claude API key is not allowed to use this model";
  if (error instanceof Anthropic.RateLimitError) return "Claude is rate limiting requests. Try again shortly";
  if (error instanceof Anthropic.APIConnectionError) return "Could not reach the Claude API. Check the connection and try again";
  if (error instanceof Anthropic.APIError) return "The Claude API request failed. Try again shortly";
  return "Something went wrong while analysing the data";
}

export async function processNextJob(generator: Generator | null): Promise<boolean> {
  const job = await Job.findOneAndUpdate(
    { status: "queued" },
    { status: "running", lockedAt: new Date() },
    { sort: { createdAt: 1 }, returnDocument: "after" },
  );
  if (!job) return false;
  try {
    const run = HANDLERS[job.type as keyof typeof HANDLERS];
    const result = await run(generator, job, job.payload ?? {});
    await Job.updateOne({ _id: job._id }, { status: "succeeded", active: false, result });
  } catch (error) {
    console.error(`Job ${job.id} failed:`, error);
    await Job.updateOne({ _id: job._id }, { status: "failed", active: false, error: publicMessage(error) });
  }
  return true;
}

export function startWorker(generator: Generator | null, intervalMs = 1000) {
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
      await processNextJob(generator);
    } catch (error) {
      console.error("Worker error:", error);
    } finally {
      busy = false;
    }
  }, intervalMs);
  return () => clearInterval(timer);
}
