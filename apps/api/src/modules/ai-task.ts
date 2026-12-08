/** Runs one AI task: request cap, usage log, evidence checks and a single retry. */
import type { z } from "zod";
import { AiError, type Generator, type Usage } from "../ai/types.ts";
import { PROMPT_VERSION } from "../ai/prompts.ts";
import { config } from "../config.ts";
import { AiRun, type Id } from "../db/models.ts";
import type { Rejection } from "../domain/evidence.ts";

export interface JobRef {
  orgId: Id;
  clientId: Id;
  _id: unknown;
}

/** AI requests this agency has made this calendar month. */
export async function monthlyAiRequests(orgId: Id): Promise<number> {
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  return AiRun.countDocuments({ orgId, createdAt: { $gte: start } });
}

export async function runTask<T, R>(task: {
  /** null when AI is off or may not see this client: the rule-based text is used instead. */
  generator: Generator | null;
  job: JobRef;
  name: string;
  system: string;
  data: unknown;
  schema: z.ZodType<T>;
  fallback: () => T;
  check: (output: T) => { value: R; accepted: number; rejected: Rejection[] };
}) {
  const { generator, job, check } = task;
  if (!generator) {
    const output = task.fallback();
    return { ...check(output), output, generatedBy: "rules" as const };
  }

  const log = (status: string, detail: string, usage?: Usage) =>
    AiRun.create({
      orgId: job.orgId,
      clientId: job.clientId,
      task: task.name,
      promptVersion: PROMPT_VERSION,
      ...usage,
      status,
      detail: detail.slice(0, 500),
    });

  const attempt = async (feedback?: string[]) => {
    if ((await monthlyAiRequests(job.orgId)) >= config.AI_MONTHLY_REQUEST_LIMIT) {
      throw new AiError("This month's AI request limit has been reached");
    }
    try {
      const { output, usage } = await generator.generate({
        system: task.system,
        data: task.data,
        schema: task.schema,
        feedback,
      });
      const checked = check(output);
      await log(checked.rejected.length ? "partly_rejected" : "ok", checked.rejected.map((r) => r.reason).join("; "), usage);
      return { ...checked, output };
    } catch (error) {
      // Failed requests count too: they still use up the vendor's quota.
      if (error instanceof AiError) await log("failed", error.message, error.usage);
      throw error;
    }
  };

  let result = await attempt();
  // One retry, only when the checks threw out everything.
  if (!result.accepted && result.rejected.length) {
    result = await attempt([...new Set(result.rejected.map((r) => r.reason))]);
  }
  return { ...result, generatedBy: "ai" as const };
}
