import type { Id } from "../db/models.ts";
import { Types } from "mongoose";
import { formatDate, type Evidence, type PrimaryMetric } from "@ami/shared";
import { AdvisorError, costUsd, PROMPT_VERSION, type Advisor, type AdvisorResult } from "../ai/advisor.ts";
import { config } from "../config.ts";
import { AiRun, Client, Decision, Recommendation, Source, type ClientDoc } from "../db/models.ts";
import { validateRecommendations } from "../domain/evidence.ts";
import { findProblems } from "../domain/rules.ts";
import { loadCampaignData, resolveRange } from "./data.ts";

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

export async function runAdvisor(
  advisor: Advisor,
  job: { orgId: Id; clientId: Id; _id: unknown },
  input: { from?: string; to?: string },
) {
  const client = (await Client.findById(job.clientId).lean()) as unknown as ClientDoc;
  const range = await resolveRange(client, input);
  const { campaigns, previous } = await loadCampaignData(client._id, range);
  const primary = client.profile!.primaryMetric as PrimaryMetric;

  // Don't re-advise on a campaign that already has a decision in progress.
  const active = await Decision.find({ clientId: client._id, status: "active" }).lean();
  const busy = new Set(active.map((d) => d.scope?.campaignId).filter(Boolean));
  const findings = findProblems(campaigns, primary, range, previous).filter(
    (f) => !busy.has(f.scope.campaignId),
  );

  const stored = await Source.find({ clientId: client._id }).sort({ statedOn: -1 }).limit(20).lean();
  const sources: Evidence[] = stored.map((s, i) => ({
    ref: `S${i + 1}`,
    type: "sourced",
    statement: `${s.title}: “${s.quote}”`,
    url: s.url ?? undefined,
    statedBy: s.statedBy || (s.kind === "web" ? "Web page" : "Client"),
    statedOn: s.statedOn!,
  }));

  const dataGaps: string[] = [];
  if (!campaigns.some((c) => c.current.length)) {
    dataGaps.push(`No campaign data between ${formatDate(range.from)} and ${formatDate(range.to)}.`);
  } else if (!findings.length) {
    dataGaps.push("No campaign crossed a problem threshold with enough data to judge it.");
  }
  // Without any measured or sourced support there is nothing to advise on, and no reason to pay for a call.
  if (!findings.length && !(sources.length && advisor.kind === "ai")) {
    return { created: 0, rejected: 0, generatedBy: advisor.kind, dataGaps };
  }

  const reviewed = await Decision.find({ clientId: client._id, status: "reviewed" })
    .sort({ updatedAt: -1 })
    .limit(10)
    .lean();
  const request = {
    primaryMetric: primary,
    profile: client.profile as Record<string, unknown>,
    findings,
    sources,
    pastDecisions: reviewed.map((d) => ({
      title: d.title!,
      verdict: d.outcome?.verdict as string,
      notes: d.outcome?.notes as string,
    })),
  };
  const context = { findings, sources, primary, campaignNames: campaigns.map((c) => c.name) };

  const log = (usage: AdvisorResult["usage"], status: string, detail = "") =>
    usage &&
    AiRun.create({
      orgId: job.orgId,
      clientId: client._id,
      task: "advisor",
      promptVersion: PROMPT_VERSION,
      ...usage,
      costUsd: costUsd(usage.model, usage.inputTokens, usage.outputTokens),
      status,
      detail: detail.slice(0, 500),
    });

  const attempt = async (feedback?: string[]) => {
    if (advisor.kind === "ai" && (await monthlyAiSpend(job.orgId)) >= config.AI_MONTHLY_BUDGET_USD) {
      throw new AdvisorError("This month's AI budget has been used up");
    }
    try {
      const result = await advisor.run({ ...request, feedback });
      const validated = validateRecommendations(result.output, context);
      await log(
        result.usage,
        validated.rejected.length ? "partly_rejected" : "ok",
        validated.rejected.map((r) => r.reason).join("; "),
      );
      return { ...validated, dataGaps: result.output.dataGaps };
    } catch (error) {
      if (error instanceof AdvisorError) await log(error.usage, "failed", error.message);
      throw error;
    }
  };

  let result = await attempt();
  // One retry, only when the checks threw out everything.
  if (!result.accepted.length && result.rejected.length) {
    result = await attempt([...new Set(result.rejected.map((r) => r.reason))]);
  }

  if (result.accepted.length) {
    await Recommendation.updateMany({ clientId: client._id, status: "new" }, { status: "superseded" });
    await Recommendation.insertMany(
      result.accepted.map((r, rank) => ({
        ...r,
        rank,
        runId: job._id,
        orgId: job.orgId,
        clientId: client._id,
        generatedBy: advisor.kind,
      })),
    );
  }
  return {
    created: result.accepted.length,
    rejected: result.rejected.length,
    generatedBy: advisor.kind,
    dataGaps: [...dataGaps, ...result.dataGaps],
  };
}
