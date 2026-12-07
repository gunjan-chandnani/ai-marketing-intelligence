import { Router } from "express";
import { formatDate, type Report as ReportDto, type ReportSummary, type Verdict } from "@ami/shared";
import { AiError, type Generator } from "../ai/claude.ts";
import { REPORT_PROMPT } from "../ai/prompts.ts";
import { ruleReport } from "../ai/rules.ts";
import { Client, Decision, Recommendation, Report, type ClientDoc } from "../db/models.ts";
import { diffDays } from "../domain/dates.ts";
import { computeAll } from "../domain/metrics.ts";
import { trendPoints } from "../domain/performance.ts";
import { reportOutputSchema, SECTIONS, validateReport } from "../domain/report.ts";
import { notFound, objectId } from "../lib/http.ts";
import { runTask, type JobRef } from "./ai-task.ts";
import { buildContext, promptData } from "./context.ts";
import { renderReportPdf } from "./report-pdf.ts";

export async function runReport(generator: Generator | null, job: JobRef, input: { from?: string; to?: string }) {
  const client = (await Client.findById(job.clientId).lean()) as unknown as ClientDoc;
  const context = await buildContext(client, input);
  if (!context.hasData) throw new AiError("There is no campaign data in this period to report on");
  const { range, primary } = context;

  const result = await runTask({
    generator,
    job,
    name: "report",
    system: REPORT_PROMPT,
    data: promptData(context),
    schema: reportOutputSchema,
    fallback: () => ruleReport(context),
    check: (output) => {
      const { commentary, rejected } = validateReport(output, {
        findings: context.findings,
        evidence: [...context.measured, ...context.sourced],
        campaignNames: context.allowedNames,
      });
      const blocks = SECTIONS.reduce((sum, s) => sum + commentary[s].length, 0);
      return { value: commentary, accepted: commentary.summary.length ? blocks : 0, rejected };
    },
  });
  if (!result.accepted) throw new AiError("The commentary did not pass the evidence checks. Please try again");

  const [recommendations, decisions] = await Promise.all([
    Recommendation.find({ clientId: client._id, status: { $in: ["new", "accepted"] } })
      .sort({ createdAt: -1, rank: 1 })
      .limit(8)
      .lean(),
    Decision.find({ clientId: client._id, status: { $ne: "abandoned" } }).sort({ startDate: -1 }).limit(8).lean(),
  ]);

  const dataGaps = [...result.output.dataGaps];
  if (!context.comparable) dataGaps.push("The previous period is not fully covered by data, so changes are not shown.");

  const data: Omit<ReportDto, keyof ReportSummary> = {
    client: {
      name: client.name,
      industry: client.profile!.industry,
      locations: client.profile!.locations,
      spendIncludesTax: client.spendIncludesTax,
    },
    primaryMetric: primary,
    comparable: context.comparable,
    kpis: context.kpis,
    channels: context.channels,
    campaigns: context.campaigns
      .filter((c) => c.current.length)
      .map((c) => ({ id: c.id, name: c.name, channel: c.channel, metrics: computeAll(c.current) }))
      .sort((a, b) => (b.metrics.spend.value ?? 0) - (a.metrics.spend.value ?? 0)),
    funnel: context.funnel,
    trend: trendPoints(primary, range, context.rows, diffDays(range.from, range.to) >= 20 ? 7 : 1),
    budget: context.budget,
    commentary: result.value,
    recommendations: recommendations.map((r) => ({
      title: r.title!,
      action: r.action!,
      status: r.status,
      evidence: r.evidence as ReportDto["recommendations"][number]["evidence"],
    })),
    decisions: decisions.map((d) => ({
      title: d.title!,
      status: d.status,
      verdict: d.outcome?.verdict as Verdict | undefined,
      reviewDate: d.reviewDate!,
    })),
    dataGaps,
  };

  const report = await Report.create({
    orgId: job.orgId,
    clientId: client._id,
    title: `Performance report, ${formatDate(range.from)} to ${formatDate(range.to)}`,
    ...range,
    generatedBy: result.generatedBy,
    data,
  });
  return {
    created: 1,
    rejected: result.rejected.length,
    generatedBy: result.generatedBy,
    dataGaps,
    reportId: report.id as string,
  };
}

type Stored = { _id: unknown; title?: string | null; from?: string | null; to?: string | null; generatedBy?: string | null; createdAt?: Date };

const toSummary = (r: Stored): ReportSummary => ({
  id: String(r._id),
  title: r.title!,
  from: r.from!,
  to: r.to!,
  generatedBy: r.generatedBy as ReportSummary["generatedBy"],
  createdAt: r.createdAt!.toISOString(),
});

export const reportsRouter = Router({ mergeParams: true });

reportsRouter.get("/", async (_req, res) => {
  const list = await Report.find({ clientId: res.locals.client._id }).select("-data").sort({ createdAt: -1 }).limit(50).lean();
  res.json(list.map((r) => toSummary(r as Stored)));
});

async function findReport(clientId: unknown, id: unknown): Promise<ReportDto> {
  const report = await Report.findOne({ _id: objectId(id), clientId: clientId as string }).lean();
  if (!report) throw notFound();
  return { ...(report.data as Omit<ReportDto, keyof ReportSummary>), ...toSummary(report as Stored) };
}

reportsRouter.get("/:id", async (req, res) => {
  res.json(await findReport(res.locals.client._id, req.params.id));
});

reportsRouter.get("/:id/pdf", async (req, res) => {
  const report = await findReport(res.locals.client._id, req.params.id);
  const slug = report.client.name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "client";
  const pdf = await renderReportPdf(report);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${slug}-${report.from}-to-${report.to}.pdf"`);
  res.send(pdf);
});

reportsRouter.delete("/:id", async (req, res) => {
  const result = await Report.deleteOne({ _id: objectId(req.params.id), clientId: res.locals.client._id });
  if (!result.deletedCount) throw notFound();
  res.json({ ok: true });
});
