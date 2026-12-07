/** Runs one AI task: budget cap, usage log, evidence checks and a single retry. */
import { Types } from "mongoose";
import type { z } from "zod";
import { AiError, costUsd, type Generator, type Usage } from "../ai/claude.ts";
import { PROMPT_VERSION } from "../ai/prompts.ts";
import { config } from "../config.ts";
import { AiRun, type Id } from "../db/models.ts";
import type { Rejection } from "../domain/evidence.ts";

export interface JobRef {
  orgId: Id;
  clientId: Id;
  _id: unknown;
}

export async function monthlyAiSpend(orgId: Id): Promise<number> {
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  const [total] = await AiRun.aggregate<{ spent: number }>([
    { $match: { orgId: new Types.ObjectId(String(orgId)), createdAt: { $gte: start } } },
    { $group: { _id: null, spent: { $sum: "$costUsd" } } },
  ]);
  return total?.spent ?? 0;
}

export async function runTask<T, R>(task: {
  /** null when no API key is configured: the rule-based text is used instead. */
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

  const log = (usage: Usage, status: string, detail: string) =>
    AiRun.create({
      orgId: job.orgId,
      clientId: job.clientId,
      task: task.name,
      promptVersion: PROMPT_VERSION,
      ...usage,
      costUsd: costUsd(usage.model, usage.inputTokens, usage.outputTokens),
      status,
      detail: detail.slice(0, 500),
    });

  const attempt = async (feedback?: string[]) => {
    if ((await monthlyAiSpend(job.orgId)) >= config.AI_MONTHLY_BUDGET_USD) {
      throw new AiError("This month's AI budget has been used up");
    }
    try {
      const { output, usage } = await generator.generate({
        system: task.system,
        data: task.data,
        schema: task.schema,
        feedback,
      });
      const checked = check(output);
      await log(usage, checked.rejected.length ? "partly_rejected" : "ok", checked.rejected.map((r) => r.reason).join("; "));
      return { ...checked, output };
    } catch (error) {
      if (error instanceof AiError && error.usage) await log(error.usage, "failed", error.message);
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
