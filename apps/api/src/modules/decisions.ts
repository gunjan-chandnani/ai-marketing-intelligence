import type { Id } from "../db/models.ts";
import { Router } from "express";
import { z } from "zod";
import {
  acceptSchema,
  dismissSchema,
  isoDate,
  manualDecisionSchema,
  METRICS,
  rangeSchema,
  reviewSchema,
  type Decision as DecisionDto,
  type Job as JobDto,
  type MetricKey,
  type PeriodValue,
  type Range,
  type Recommendation as RecommendationDto,
  type Scope,
} from "@ami/shared";
import { Decision, Job, Recommendation, type ClientDoc } from "../db/models.ts";
import { addDays, todayIn } from "../domain/dates.ts";
import { computeMetric } from "../domain/metrics.ts";
import { decisionPeriods, evaluateOutcome, MAX_REVIEW_DAYS, MIN_REVIEW_DAYS } from "../domain/outcomes.ts";
import { ApiError, notFound, objectId, parse } from "../lib/http.ts";
import { latestDataDate, loadRows } from "./data.ts";

type Doc = { _id: unknown; createdAt?: Date } & Record<string, unknown>;

const toRecommendation = (r: Doc): RecommendationDto =>
  ({
    ...r,
    id: String(r._id),
    createdAt: r.createdAt?.toISOString(),
    _id: undefined,
    orgId: undefined,
    clientId: undefined,
  }) as unknown as RecommendationDto;

const toDecision = (d: Doc, today: string): DecisionDto =>
  ({
    ...d,
    id: String(d._id),
    due: d.status === "active" && String(d.reviewDate) <= today,
    recommendationId: d.recommendationId ? String(d.recommendationId) : undefined,
    outcome: d.outcome ?? undefined,
    _id: undefined,
    orgId: undefined,
    clientId: undefined,
  }) as unknown as DecisionDto;

async function measure(clientId: Id, scope: Scope, key: MetricKey, range: Range): Promise<PeriodValue> {
  const campaignId = scope.level === "campaign" ? scope.campaignId : undefined;
  const { value, sample } = computeMetric(key, await loadRows(clientId, range, campaignId));
  return { value, sample, from: range.from, to: range.to };
}

/** The baseline is always calculated here; the browser can't supply it. */
async function prepare(client: ClientDoc, scope: Scope, key: MetricKey, startDate: string, reviewDate: string) {
  const latest = await latestDataDate(client._id);
  if (!latest) throw new ApiError(400, "NO_DATA", "Import campaign data before recording a decision");
  const periods = decisionPeriods(startDate, reviewDate, latest);
  if (periods.days < MIN_REVIEW_DAYS || periods.days > MAX_REVIEW_DAYS) {
    throw new ApiError(
      400,
      "BAD_REVIEW_DATE",
      `Set the review date ${MIN_REVIEW_DAYS} to ${MAX_REVIEW_DAYS} days after the start date`,
    );
  }
  return measure(client._id, scope, key, periods.baseline);
}

export const advisorRouter = Router({ mergeParams: true });

advisorRouter.post("/advisor/runs", async (req, res) => {
  const payload = parse(rangeSchema, req.body ?? {});
  try {
    const job = await Job.create({
      orgId: res.locals.auth.orgId,
      clientId: res.locals.client._id,
      type: "advisor",
      payload,
    });
    res.status(202).json({ jobId: job.id });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      throw new ApiError(409, "ALREADY_RUNNING", "An analysis is already running for this client");
    }
    throw error;
  }
});

advisorRouter.get("/jobs/:id", async (req, res) => {
  const job = await Job.findOne({ _id: objectId(req.params.id), clientId: res.locals.client._id }).lean();
  if (!job) throw notFound();
  const dto: JobDto = {
    id: String(job._id),
    status: job.status,
    error: job.error ?? undefined,
    result: job.result,
  };
  res.json(dto);
});

advisorRouter.get("/recommendations", async (req, res) => {
  const { status } = parse(
    z.object({ status: z.enum(["new", "accepted", "dismissed", "superseded"]).default("new") }),
    req.query,
  );
  const list = await Recommendation.find({ clientId: res.locals.client._id, status })
    .sort({ createdAt: -1, rank: 1 })
    .limit(50)
    .lean();
  res.json(list.map((r) => toRecommendation(r as unknown as Doc)));
});

async function openRecommendation(clientId: Id, id: unknown) {
  const rec = await Recommendation.findOne({ _id: objectId(id), clientId }).lean();
  if (!rec) throw notFound();
  if (rec.status !== "new") throw new ApiError(409, "NOT_OPEN", "This recommendation has already been handled");
  return rec;
}

/** Reference values to help the user choose a target. All calculated, none predicted. */
advisorRouter.get("/recommendations/:id/target-options", async (req, res) => {
  const client = res.locals.client;
  const rec = await openRecommendation(client._id, req.params.id);
  const { scopeLevel, startDate, reviewDate } = parse(
    z.object({ scopeLevel: z.enum(["campaign", "client"]), startDate: isoDate, reviewDate: isoDate }),
    req.query,
  );
  const key = rec.metricKey as MetricKey;
  const scope = { ...(rec.scope as Scope), level: scopeLevel };
  const baseline = await prepare(client, scope, key, startDate, reviewDate);
  const account = await measure(client._id, { level: "client" }, key, baseline);

  const down = rec.direction === "decrease";
  const options: { label: string; value: number }[] = [];
  if (baseline.value !== null) {
    for (const step of [10, 20]) {
      const factor = down ? 1 - step / 100 : 1 + step / 100;
      const value = baseline.value * factor;
      options.push({
        label: `${step}% ${down ? "lower" : "higher"} than baseline`,
        value: METRICS[key].unit === "paise" ? Math.round(value) : value,
      });
    }
  }
  if (scopeLevel === "campaign" && account.value !== null) {
    options.push({ label: "Match the whole account", value: account.value });
  }
  res.json({ baseline, options });
});

advisorRouter.post("/recommendations/:id/accept", async (req, res) => {
  const input = parse(acceptSchema, req.body);
  const client = res.locals.client;
  const rec = await openRecommendation(client._id, req.params.id);
  const original = rec.scope as Scope;
  if (input.scopeLevel === "campaign" && !original.campaignId) {
    throw new ApiError(400, "NO_CAMPAIGN", "This recommendation is not about a single campaign");
  }
  const scope = { ...original, level: input.scopeLevel };
  const key = rec.metricKey as MetricKey;
  const baseline = await prepare(client, scope, key, input.startDate, input.reviewDate);

  // Claim the recommendation first so two clicks can't create two decisions.
  const claimed = await Recommendation.updateOne({ _id: rec._id, status: "new" }, { status: "accepted" });
  if (!claimed.modifiedCount) throw new ApiError(409, "NOT_OPEN", "This recommendation has already been handled");

  const decision = await Decision.create({
    orgId: res.locals.auth.orgId,
    clientId: client._id,
    recommendationId: rec._id,
    title: rec.title,
    hypothesis: rec.action,
    scope,
    metricKey: key,
    direction: rec.direction,
    targetValue: input.targetValue,
    baseline,
    startDate: input.startDate,
    reviewDate: input.reviewDate,
  });
  res.status(201).json({ id: decision.id });
});

advisorRouter.post("/recommendations/:id/dismiss", async (req, res) => {
  const { reason } = parse(dismissSchema, req.body);
  const rec = await openRecommendation(res.locals.client._id, req.params.id);
  await Recommendation.updateOne({ _id: rec._id }, { status: "dismissed", dismissReason: reason });
  res.json({ ok: true });
});

advisorRouter.get("/decisions", async (_req, res) => {
  const list = await Decision.find({ clientId: res.locals.client._id }).sort({ startDate: -1 }).limit(100).lean();
  const today = todayIn(res.locals.client.timezone);
  res.json(list.map((d) => toDecision(d as unknown as Doc, today)));
});

advisorRouter.post("/decisions", async (req, res) => {
  const input = parse(manualDecisionSchema, req.body);
  const client = res.locals.client;
  const scope: Scope = { level: "client" };
  const baseline = await prepare(client, scope, input.metricKey, input.startDate, input.reviewDate);
  const decision = await Decision.create({
    ...input,
    orgId: res.locals.auth.orgId,
    clientId: client._id,
    scope,
    baseline,
  });
  res.status(201).json({ id: decision.id });
});

async function activeDecision(clientId: Id, id: unknown) {
  const decision = await Decision.findOne({ _id: objectId(id), clientId });
  if (!decision) throw notFound();
  if (decision.status !== "active") throw new ApiError(409, "NOT_ACTIVE", "This decision is already closed");
  return decision;
}

advisorRouter.post("/decisions/:id/abandon", async (req, res) => {
  const decision = await activeDecision(res.locals.client._id, req.params.id);
  await Decision.updateOne({ _id: decision._id }, { status: "abandoned" });
  res.json({ ok: true });
});

advisorRouter.post("/decisions/:id/review", async (req, res) => {
  const input = parse(reviewSchema, req.body);
  const client = res.locals.client;
  const decision = await activeDecision(client._id, req.params.id);
  if (todayIn(client.timezone) < decision.reviewDate!) {
    throw new ApiError(409, "NOT_DUE", "This decision can be reviewed on or after its review date");
  }
  const key = decision.metricKey as MetricKey;
  const scope = decision.scope as Scope;
  const period = { from: decision.startDate!, to: addDays(decision.reviewDate!, -1) };
  const review = await measure(client._id, scope, key, period);
  const result = evaluateOutcome({
    metricKey: key,
    direction: decision.direction as "increase" | "decrease",
    targetValue: decision.targetValue!,
    baseline: decision.baseline as PeriodValue,
    review,
    latestDataDate: await latestDataDate(client._id),
  });
  // An incomplete period is not closed: the user can import the missing data and review again.
  if (result.inconclusiveReason === "Data for the review period is incomplete") {
    throw new ApiError(409, "DATA_INCOMPLETE", `Import data up to ${period.to} before reviewing this decision`);
  }
  await Decision.updateOne(
    { _id: decision._id, status: "active" },
    { status: "reviewed", outcome: { ...review, ...result, ...input, reviewedAt: new Date().toISOString() } },
  );
  res.json({ verdict: result.verdict });
});
