/** Background job processing, kept separate so it can later run as its own service. */
import { AiError, type Generator } from "./ai/types.ts";
import { config } from "./config.ts";
import { Client, Job } from "./db/models.ts";
import { runAdvisor } from "./modules/advisor-run.ts";
import { runPersonas } from "./modules/personas.ts";
import { runReport } from "./modules/reports.ts";

const STALE_MS = 10 * 60_000;

const HANDLERS = { advisor: runAdvisor, personas: runPersonas, report: runReport };

/** Providers turn every failure into an AiError whose message is safe to show. */
const publicMessage = (error: unknown) =>
  error instanceof AiError ? error.message : "Something went wrong while analysing the data";

/** Real client data goes to the AI vendor only when the operator has allowed it. */
async function allowedFor(clientId: unknown, ai: Generator | null): Promise<Generator | null> {
  if (!ai || config.AI_CLIENT_DATA === "all") return ai;
  const client = await Client.findById(clientId).select("isDemo").lean();
  return client?.isDemo ? ai : null;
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
    const result = await run(await allowedFor(job.clientId, generator), job, job.payload ?? {});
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
