import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { METRIC_KEYS, rangeSchema, type Breakdown, type PrimaryMetric } from "@ami/shared";
import { addDays, diffDays, previousRange } from "../domain/dates.ts";
import { compareMetric, computeAll, coverage, MIN_COVERAGE } from "../domain/metrics.ts";
import { budgetPacing, channelPerformance, funnelStages, trendPoints } from "../domain/performance.ts";
import { findProblems } from "../domain/rules.ts";
import { parse } from "../lib/http.ts";
import { loadCampaignData, loadRows, resolveRange } from "./data.ts";

export const analyticsRouter = Router({ mergeParams: true });

const rangeFor = (req: Request, res: Response) => resolveRange(res.locals.client, parse(rangeSchema, req.query));

analyticsRouter.get("/summary", async (req, res) => {
  const range = await rangeFor(req, res);
  const previous = previousRange(range.from, range.to);
  const [current, before] = await Promise.all([
    loadRows(res.locals.client._id, range),
    loadRows(res.locals.client._id, previous),
  ]);
  // A half-empty earlier period would make every total look like it jumped.
  const comparable = coverage(before, diffDays(range.from, range.to) + 1) >= MIN_COVERAGE;
  const monthRows = await loadRows(res.locals.client._id, { from: `${range.to.slice(0, 7)}-01`, to: range.to });
  res.json({
    budget: budgetPacing(monthRows, res.locals.client.profile!.monthlyBudgetMinor, range.to),
    range,
    previous,
    comparable,
    hasData: current.length > 0,
    metrics: Object.fromEntries(METRIC_KEYS.map((k) => [k, compareMetric(k, current, comparable ? before : [])])),
  });
});

analyticsRouter.get("/trend", async (req, res) => {
  const { metric } = parse(z.object({ metric: z.enum(METRIC_KEYS).default("spend") }), req.query);
  const range = await rangeFor(req, res);
  const days = diffDays(range.from, range.to) + 1;
  const previous = previousRange(range.from, range.to);
  const [rows, before] = await Promise.all([
    loadRows(res.locals.client._id, range),
    loadRows(res.locals.client._id, previous),
  ]);
  const comparable = coverage(before, days) >= MIN_COVERAGE;
  const step = days > 92 ? 7 : 1;
  // Each earlier point sits exactly one period before its partner.
  const earlier = before.map((r) => ({ ...r, date: addDays(r.date, days) }));
  const past = trendPoints(metric, range, earlier, step);
  const points = trendPoints(metric, range, rows, step).map((point, i) => ({
    ...point,
    previous: comparable ? past[i]!.value : null,
  }));
  res.json({ range, metric, grain: step === 1 ? "day" : "week", comparable, points });
});

analyticsRouter.get("/channels", async (req, res) => {
  const range = await rangeFor(req, res);
  const { campaigns } = await loadCampaignData(res.locals.client._id, range);
  const channels = [...new Set(campaigns.map((c) => c.channel))];
  const result: Breakdown[] = channels
    .map((channel) => {
      const rows = campaigns.filter((c) => c.channel === channel).flatMap((c) => c.current);
      return rows.length ? { id: channel, name: channel, channel, metrics: computeAll(rows) } : null;
    })
    .filter((c) => c !== null)
    .sort((a, b) => (b.metrics.spend.value ?? 0) - (a.metrics.spend.value ?? 0));
  const primary = res.locals.client.profile!.primaryMetric as PrimaryMetric;
  res.json({ range, channels: result, performance: channelPerformance(campaigns, primary) });
});

analyticsRouter.get("/campaigns", async (req, res) => {
  const range = await rangeFor(req, res);
  const { campaigns } = await loadCampaignData(res.locals.client._id, range);
  const result: Breakdown[] = campaigns
    .filter((c) => c.current.length)
    .map((c) => ({ id: c.id, name: c.name, channel: c.channel, metrics: computeAll(c.current) }))
    .sort((a, b) => (b.metrics.spend.value ?? 0) - (a.metrics.spend.value ?? 0));
  res.json({ range, campaigns: result });
});

analyticsRouter.get("/funnel", async (req, res) => {
  const range = await rangeFor(req, res);
  res.json({ range, stages: funnelStages(await loadRows(res.locals.client._id, range)) });
});

analyticsRouter.get("/findings", async (req, res) => {
  const range = await rangeFor(req, res);
  const { campaigns, previous } = await loadCampaignData(res.locals.client._id, range);
  const primary = res.locals.client.profile!.primaryMetric as PrimaryMetric;
  res.json({ range, findings: findProblems(campaigns, primary, range, previous) });
});
