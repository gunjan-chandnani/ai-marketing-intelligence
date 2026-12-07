/** Account-level views used by the dashboard, the AI evidence pack and the report. */
import type { BudgetPacing, ChannelPerformance, FunnelStage, MetricKey, PrimaryMetric, Range } from "@ami/shared";
import { addDays, diffDays } from "./dates.ts";
import { computeMetric, coverage, MIN_COVERAGE, type MetricRow } from "./metrics.ts";
import type { CampaignData } from "./rules.ts";

/** The thing a client's success metric counts. */
export const RESULT_METRIC: Record<PrimaryMetric, MetricKey> = { cpl: "leads", cac: "customers", roas: "revenue" };

const value = (key: MetricKey, rows: MetricRow[]) => computeMetric(key, rows).value;
const share = (part: number | null, total: number | null) => (part === null || !total ? null : part / total);

export function channelPerformance(campaigns: CampaignData[], primary: PrimaryMetric): ChannelPerformance[] {
  const all = campaigns.flatMap((c) => c.current);
  const result = RESULT_METRIC[primary];
  return [...new Set(campaigns.map((c) => c.channel))]
    .map((channel) => ({ channel, rows: campaigns.filter((c) => c.channel === channel).flatMap((c) => c.current) }))
    .filter(({ rows }) => rows.length)
    .map(({ channel, rows }) => ({
      channel,
      spend: value("spend", rows),
      results: value(result, rows),
      spendShare: share(value("spend", rows), value("spend", all)),
      resultShare: share(value(result, rows), value(result, all)),
      primary: value(primary, rows),
      ctr: value("ctr", rows),
    }))
    .sort((a, b) => (b.spend ?? 0) - (a.spend ?? 0));
}

export function funnelStages(rows: MetricRow[]): FunnelStage[] {
  const keys: MetricKey[] = ["impressions", "clicks", "leads", "qualifiedLeads", "customers"];
  const stages: FunnelStage[] = [];
  let previous: number | null = null;
  for (const key of keys) {
    const current = value(key, rows);
    if (current === null) continue; // stages the client doesn't track are left out
    stages.push({ key, value: current, rateFromPrevious: previous ? current / previous : null });
    previous = current;
  }
  return stages;
}

/** Month-to-date spend against budget, only when the month so far is actually covered by data. */
export function budgetPacing(
  monthRows: (MetricRow & { date: string })[],
  budgetMinor: number | null | undefined,
  to: string,
): BudgetPacing | null {
  if (!budgetMinor) return null;
  const month = to.slice(0, 7);
  const rows = monthRows.filter((r) => r.date.startsWith(month) && r.date <= to);
  const daysElapsed = Number(to.slice(8, 10));
  const spentMinor = value("spend", rows);
  if (spentMinor === null || coverage(rows, daysElapsed) < MIN_COVERAGE) return null;
  const [year, number] = month.split("-").map(Number) as [number, number];
  const daysInMonth = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return { month, budgetMinor, spentMinor, daysElapsed, daysInMonth, pace: spentMinor / ((budgetMinor * daysElapsed) / daysInMonth) };
}

/** Weekly points for long ranges. Leftover days are dropped from the start, so no point is a part-week. */
export function trendPoints(
  key: MetricKey,
  range: Range,
  rows: (MetricRow & { date: string })[],
  step: 1 | 7,
): { date: string; value: number | null }[] {
  const days = diffDays(range.from, range.to) + 1;
  const points = [];
  for (let from = addDays(range.from, days % step); from <= range.to; from = addDays(from, step)) {
    const to = addDays(from, step - 1);
    points.push({ date: from, value: value(key, rows.filter((r) => r.date >= from && r.date <= to)) });
  }
  return points;
}
