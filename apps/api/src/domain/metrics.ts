import { METRIC_KEYS, METRICS, type ComparedMetric, type MetricKey, type MetricValue } from "@ami/shared";

export const FIELDS = [
  "impressions",
  "clicks",
  "spendMinor",
  "conversions",
  "leads",
  "qualifiedLeads",
  "customers",
  "revenueMinor",
] as const;
export type Field = (typeof FIELDS)[number];

/** null means "not tracked"; 0 means "tracked, and none". */
export type MetricRow = Partial<Record<Field, number | null>>;

const TOTALS: Partial<Record<MetricKey, Field>> = {
  spend: "spendMinor",
  impressions: "impressions",
  clicks: "clicks",
  conversions: "conversions",
  leads: "leads",
  qualifiedLeads: "qualifiedLeads",
  customers: "customers",
  revenue: "revenueMinor",
};

const RATIOS: Partial<Record<MetricKey, { top: Field; bottom: Field; sample: Field }>> = {
  ctr: { top: "clicks", bottom: "impressions", sample: "impressions" },
  cpc: { top: "spendMinor", bottom: "clicks", sample: "clicks" },
  cvr: { top: "conversions", bottom: "clicks", sample: "clicks" },
  cpl: { top: "spendMinor", bottom: "leads", sample: "leads" },
  cac: { top: "spendMinor", bottom: "customers", sample: "customers" },
  roas: { top: "revenueMinor", bottom: "spendMinor", sample: "customers" },
};

/** Practical guards against judging tiny numbers. Not statistical significance tests. */
export const MIN_SAMPLE: Record<MetricKey, number> = {
  spend: 7,
  impressions: 7,
  clicks: 7,
  conversions: 7,
  leads: 7,
  qualifiedLeads: 7,
  customers: 7,
  revenue: 7,
  ctr: 1000,
  cpc: 100,
  cvr: 100,
  cpl: 20,
  cac: 10,
  roas: 10,
};

const has = (row: MetricRow, field: Field) => row[field] !== null && row[field] !== undefined;

export function computeMetric(key: MetricKey, rows: MetricRow[]): MetricValue {
  const totalField = TOTALS[key];
  if (totalField) {
    const tracked = rows.filter((r) => has(r, totalField));
    if (!tracked.length) return { key, value: null, sample: 0, reason: "NOT_TRACKED" };
    return { key, value: tracked.reduce((sum, r) => sum + r[totalField]!, 0), sample: tracked.length };
  }

  const ratio = RATIOS[key]!;
  // Only rows where both sides are tracked, so a gap in one column can't skew the ratio.
  const usable = rows.filter((r) => has(r, ratio.top) && has(r, ratio.bottom));
  if (!usable.length) return { key, value: null, sample: 0, reason: "NOT_TRACKED" };

  let top = 0;
  let bottom = 0;
  let sample = 0;
  for (const row of usable) {
    top += row[ratio.top]!;
    bottom += row[ratio.bottom]!;
    sample += row[ratio.sample] ?? 0;
  }
  if (bottom === 0) return { key, value: null, sample, reason: "ZERO_DENOMINATOR" };

  const value = METRICS[key].unit === "paise" ? Math.round(top / bottom) : top / bottom;
  return { key, value, sample };
}

export function computeAll(rows: MetricRow[]): Record<MetricKey, MetricValue> {
  return Object.fromEntries(METRIC_KEYS.map((key) => [key, computeMetric(key, rows)])) as Record<
    MetricKey,
    MetricValue
  >;
}

/** A period counts as complete when nearly every day in it has data. */
export const MIN_COVERAGE = 0.9;

export function coverage(rows: { date: string }[], days: number): number {
  return days > 0 ? new Set(rows.map((r) => r.date)).size / days : 0;
}

export function percentChange(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null;
  return ((current - previous) / previous) * 100;
}

export function compareMetric(key: MetricKey, current: MetricRow[], previous: MetricRow[]): ComparedMetric {
  const now = computeMetric(key, current);
  const before = computeMetric(key, previous).value;
  return { ...now, previous: before, changePct: percentChange(now.value, before) };
}
