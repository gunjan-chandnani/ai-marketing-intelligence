/**
 * The evidence pack: everything an AI task may cite, calculated here with an ID on each item.
 * The advisor, personas and reports all read from this, so they can't disagree about the numbers.
 */
import {
  CHANNEL_LABELS,
  formatDate,
  formatMetric,
  METRICS,
  type Channel,
  type Evidence,
  type MetricKey,
  type PrimaryMetric,
  type Range,
} from "@ami/shared";
import { Source, type ClientDoc } from "../db/models.ts";
import { diffDays } from "../domain/dates.ts";
import { compareMetric, coverage, MIN_COVERAGE } from "../domain/metrics.ts";
import { budgetPacing, channelPerformance, funnelStages, RESULT_METRIC } from "../domain/performance.ts";
import { findProblems } from "../domain/rules.ts";
import { loadCampaignData, loadRows, resolveRange } from "./data.ts";

export const percent = (ratio: number | null) => (ratio === null ? "n/a" : `${Math.round(ratio * 100)}%`);

async function sourcedEvidence(client: ClientDoc) {
  const profile = client.profile!;
  const entries: [string, string][] = [
    ["Industry", profile.industry],
    ["What is sold", profile.offer],
    ["Locations served", profile.locations],
    ["Goals", profile.goals],
  ];
  const fromProfile: Evidence[] = entries
    .filter(([, text]) => text)
    .map(([label, text], i) => ({ ref: `P${i + 1}`, type: "sourced", statement: `${label}: ${text}`, statedBy: "Business profile" }));

  const stored = await Source.find({ clientId: client._id }).sort({ statedOn: -1, _id: 1 }).limit(20).lean();
  const statements: Evidence[] = stored.map((s, i) => ({
    ref: `S${i + 1}`,
    type: "sourced",
    statement: `${s.title}: “${s.quote}”`,
    url: s.url ?? undefined,
    statedBy: s.statedBy || (s.kind === "web" ? "Web page" : "Client"),
    statedOn: s.statedOn!,
  }));
  return { sourced: [...fromProfile, ...statements], statements };
}

export async function buildContext(client: ClientDoc, input: { from?: string; to?: string }) {
  const range = await resolveRange(client, input);
  const primary = client.profile!.primaryMetric as PrimaryMetric;
  const { campaigns, previous } = await loadCampaignData(client._id, range);
  const rows = campaigns.flatMap((c) => c.current) as Awaited<ReturnType<typeof loadRows>>;
  const before = campaigns.flatMap((c) => c.previous) as typeof rows;
  const comparable = coverage(before, diffDays(range.from, range.to) + 1) >= MIN_COVERAGE;

  const dates = (r: Range) => `${formatDate(r.from)} to ${formatDate(r.to)}`;
  const measured: Evidence[] = [];
  const add = (statement: string, metric?: Evidence["metric"]) => {
    const ref = `M${measured.length + 1}`;
    measured.push({ ref, type: "measured", statement, metric });
    return ref;
  };

  const keys = [...new Set<MetricKey>([primary, "spend", RESULT_METRIC[primary], "ctr", "cvr", "customers", "roas"])];
  const kpis = keys.map((key) => compareMetric(key, rows, comparable ? before : [])).filter((k) => k.value !== null);
  for (const kpi of kpis) {
    const change = kpi.previous === null ? "" : `, previously ${formatMetric(kpi.key, kpi.previous)} (${dates(previous)})`;
    add(`Whole account. ${METRICS[kpi.key].label}: ${formatMetric(kpi.key, kpi.value)} (${dates(range)})${change}`, {
      key: kpi.key,
      value: kpi.value,
      sample: kpi.sample,
      ...range,
    });
  }

  const channels = channelPerformance(campaigns, primary);
  const resultLabel = METRICS[RESULT_METRIC[primary]].label.toLowerCase();
  const channelRefs: { channel: Channel; ref: string }[] = channels.map((c) => ({
    channel: c.channel,
    ref: add(
      `${CHANNEL_LABELS[c.channel]}: ${percent(c.spendShare)} of spend, ${percent(c.resultShare)} of ${resultLabel}, ` +
        `${METRICS[primary].label.toLowerCase()} ${formatMetric(primary, c.primary)} (${dates(range)})`,
    ),
  }));

  const funnel = funnelStages(rows);
  for (let i = 1; i < funnel.length; i++) {
    const [from, to] = [METRICS[funnel[i - 1]!.key].label, METRICS[funnel[i]!.key].label];
    const rate = funnel[i]!.rateFromPrevious;
    if (rate !== null) add(`${from} to ${to.toLowerCase()}: ${(rate * 100).toFixed(2)}% (${dates(range)})`);
  }

  const monthStart = `${range.to.slice(0, 7)}-01`;
  const budget = budgetPacing(
    await loadRows(client._id, { from: monthStart, to: range.to }),
    client.profile!.monthlyBudgetMinor,
    range.to,
  );
  if (budget) {
    add(
      `Month to date: ${formatMetric("spend", budget.spentMinor)} spent of a ${formatMetric("spend", budget.budgetMinor)} ` +
        `monthly budget after ${budget.daysElapsed} of ${budget.daysInMonth} days (${percent(budget.pace)} of planned pace)`,
    );
  }

  return {
    range,
    previous,
    primary,
    comparable,
    campaigns,
    rows,
    hasData: rows.length > 0,
    findings: findProblems(campaigns, primary, range, previous),
    measured,
    channelRefs,
    kpis,
    channels,
    funnel,
    budget,
    ...(await sourcedEvidence(client)),
    allowedNames: [client.name, ...campaigns.map((c) => c.name)],
  };
}

export type Context = Awaited<ReturnType<typeof buildContext>>;

const brief = (list: Evidence[]) => list.map((e) => ({ id: e.ref, statement: e.statement, statedBy: e.statedBy }));

/** The part of the pack every prompt receives. */
export const promptData = (context: Context) => ({
  primaryMetric: METRICS[context.primary].label,
  period: context.range,
  business: brief(context.sourced),
  measured: brief(context.measured),
  findings: context.findings.map((f) => ({
    ref: f.ref,
    title: f.title,
    explanation: f.explanation,
    campaign: f.scope.campaignName,
    channel: f.scope.channel,
    strength: f.strength,
    evidence: brief(f.evidence),
  })),
});
