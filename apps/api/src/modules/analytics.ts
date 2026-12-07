import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { METRIC_KEYS, rangeSchema, type Breakdown, type FunnelStage, type MetricKey } from "@ami/shared";
import { addDays, diffDays, previousRange } from "../domain/dates.ts";
import { compareMetric, computeAll, computeMetric } from "../domain/metrics.ts";
import { findProblems } from "../domain/rules.ts";
import { parse } from "../lib/http.ts";
import { loadCampaignData, loadRows, resolveRange } from "./data.ts";

export const analyticsRouter = Router({ mergeParams: true });

const MAX_DAYS = 731;

async function rangeFor(req: Request, res: Response) {
  const range = await resolveRange(res.locals.client, parse(rangeSchema, req.query));
  if (diffDays(range.from, range.to) >= MAX_DAYS) range.from = addDays(range.to, -(MAX_DAYS - 1));
  return range;
}

analyticsRouter.get("/summary", async (req, res) => {
  const range = await rangeFor(req, res);
  const previous = previousRange(range.from, range.to);
  const [current, before] = await Promise.all([
    loadRows(res.locals.client._id, range),
    loadRows(res.locals.client._id, previous),
  ]);
  res.json({
    range,
    previous,
    hasData: current.length > 0,
    metrics: Object.fromEntries(METRIC_KEYS.map((k) => [k, compareMetric(k, current, before)])),
  });
});

analyticsRouter.get("/trend", async (req, res) => {
  const { metric } = parse(z.object({ metric: z.enum(METRIC_KEYS).default("spend") }), req.query);
  const range = await rangeFor(req, res);
  const rows = await loadRows(res.locals.client._id, range);
  // Weekly points for long ranges, so the line stays readable.
  const step = diffDays(range.from, range.to) > 92 ? 7 : 1;
  const points = [];
  for (let from = range.from; from <= range.to; from = addDays(from, step)) {
    const to = addDays(from, step - 1);
    const bucket = rows.filter((r) => r.date >= from && r.date <= to);
    points.push({ date: from, value: computeMetric(metric, bucket).value });
  }
  res.json({ range, metric, grain: step === 1 ? "day" : "week", points });
});

analyticsRouter.get("/channels", async (req, res) => {
  const range = await rangeFor(req, res);
  const { campaigns } = await loadCampaignData(res.locals.client._id, range);
  const channels = [...new Set(campaigns.map((c) => c.channel))];
  const result: Breakdown[] = channels
    .map((channel) => {
      const rows = campaigns.filter((c) => c.channel === channel).flatMap((c) => c.current);
      return { id: channel, name: channel, channel, metrics: computeAll(rows), rows: rows.length };
    })
    .filter((c) => c.rows > 0)
    .map(({ rows: _rows, ...c }) => c)
    .sort((a, b) => (b.metrics.spend.value ?? 0) - (a.metrics.spend.value ?? 0));
  res.json({ range, channels: result });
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
  const rows = await loadRows(res.locals.client._id, range);
  const keys: MetricKey[] = ["impressions", "clicks", "leads", "qualifiedLeads", "customers"];
  let previous: number | null = null;
  const stages: FunnelStage[] = [];
  for (const key of keys) {
    const { value } = computeMetric(key, rows);
    if (value === null) continue; // stages the client doesn't track are left out
    stages.push({ key, value, rateFromPrevious: previous ? value / previous : null });
    previous = value;
  }
  res.json({ range, stages });
});

analyticsRouter.get("/findings", async (req, res) => {
  const range = await rangeFor(req, res);
  const { campaigns, previous } = await loadCampaignData(res.locals.client._id, range);
  const primary = res.locals.client.profile!.primaryMetric as "cpl" | "cac" | "roas";
  res.json({ range, findings: findProblems(campaigns, primary, range, previous) });
});
