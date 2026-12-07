import { formatDate, METRICS } from "@ami/shared";
import type { Generator } from "../ai/claude.ts";
import { ADVISOR_PROMPT } from "../ai/prompts.ts";
import { ruleAdvice } from "../ai/rules.ts";
import { Client, Decision, Recommendation, type ClientDoc } from "../db/models.ts";
import { advisorOutputSchema, validateRecommendations } from "../domain/evidence.ts";
import { runTask, type JobRef } from "./ai-task.ts";
import { buildContext, promptData } from "./context.ts";

/** Dismissed advice about the same campaign and problem stays away this long. */
const DISMISS_DAYS = 30;

export async function runAdvisor(generator: Generator | null, job: JobRef, input: { from?: string; to?: string }) {
  const client = (await Client.findById(job.clientId).lean()) as unknown as ClientDoc;
  const context = await buildContext(client, input);
  const [active, reviewed, dismissed] = await Promise.all([
    Decision.find({ clientId: client._id, status: "active" }).lean(),
    Decision.find({ clientId: client._id, status: "reviewed" }).sort({ updatedAt: -1 }).limit(10).lean(),
    Recommendation.find({
      clientId: client._id,
      status: "dismissed",
      updatedAt: { $gte: new Date(Date.now() - DISMISS_DAYS * 86_400_000) },
    })
      .sort({ updatedAt: -1 })
      .limit(30)
      .lean(),
  ]);

  const busy = new Set(active.map((d) => d.scope?.campaignId).filter(Boolean));
  const refused = new Set(dismissed.map((d) => `${d.scope?.campaignId}|${d.rule}`));
  const findings = context.findings.filter(
    (f) => !busy.has(f.scope.campaignId) && !refused.has(`${f.scope.campaignId}|${f.rule}`),
  );

  const dataGaps: string[] = [];
  if (!context.hasData) {
    dataGaps.push(`No campaign data between ${formatDate(context.range.from)} and ${formatDate(context.range.to)}.`);
  } else if (!findings.length) {
    dataGaps.push("No campaign needs new advice: none crossed a threshold that isn't already being tested or dismissed.");
  }
  // With nothing detected and nothing the client has told us, there is no reason to pay for a call.
  if (!findings.length && !(generator && context.statements.length)) {
    return { created: 0, rejected: 0, generatedBy: generator ? "ai" : "rules", dataGaps };
  }

  const result = await runTask({
    generator,
    job,
    name: "advisor",
    system: ADVISOR_PROMPT,
    data: {
      ...promptData({ ...context, findings }),
      pastDecisions: reviewed.map((d) => ({
        title: d.title,
        metric: METRICS[d.metricKey as keyof typeof METRICS].label,
        verdict: d.outcome?.verdict as string,
        notes: d.outcome?.notes as string,
      })),
      activeDecisions: active.map((d) => ({ title: d.title, campaign: d.scope?.campaignName as string })),
      dismissed: dismissed.map((d) => ({
        title: d.title,
        campaign: d.scope?.campaignName as string,
        reason: d.dismissReason,
      })),
    },
    schema: advisorOutputSchema,
    fallback: () => ruleAdvice(findings),
    check: (output) => {
      const { accepted, rejected } = validateRecommendations(output, {
        findings,
        evidence: [...context.measured, ...context.sourced],
        campaignNames: context.allowedNames,
      });
      return { value: accepted, accepted: accepted.length, rejected };
    },
  });

  if (result.value.length) {
    await Recommendation.updateMany({ clientId: client._id, status: "new" }, { status: "superseded" });
    await Recommendation.insertMany(
      result.value.map((r, rank) => ({
        ...r,
        rank,
        runId: job._id,
        orgId: job.orgId,
        clientId: client._id,
        generatedBy: result.generatedBy,
      })),
    );
  }
  return {
    created: result.value.length,
    rejected: result.rejected.length,
    generatedBy: result.generatedBy,
    dataGaps: [...dataGaps, ...result.output.dataGaps],
  };
}
