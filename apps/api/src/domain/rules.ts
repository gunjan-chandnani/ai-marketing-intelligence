import {
  CHANNEL_LABELS,
  formatDate,
  formatInr,
  formatMetric,
  METRICS,
  type Channel,
  type Evidence,
  type Finding,
  type MetricKey,
  type PrimaryMetric,
  type Range,
  type Strength,
} from "@ami/shared";
import { computeMetric, MIN_SAMPLE, type MetricRow } from "./metrics.ts";

export interface CampaignData {
  id: string;
  name: string;
  channel: Channel;
  current: MetricRow[];
  previous: MetricRow[];
}

export const THRESHOLDS = {
  /** Spend with zero results before it is worth flagging (₹5,000). */
  noResultSpendMinor: 500_000,
  costWorseBy: 1.4,
  costBetterBy: 0.7,
  worseningBy: 1.3,
  conversionBelow: 0.5,
  ctrBelow: 0.6,
};

const MAX_FINDINGS = 8;

export function strengthFor(sample: number, minimum: number): Strength {
  if (sample >= minimum * 3) return "strong";
  return sample >= minimum ? "moderate" : "limited";
}

const num = (key: MetricKey, rows: MetricRow[]) => computeMetric(key, rows).value;

type Draft = Omit<Finding, "ref" | "evidence"> & { evidence: Omit<Evidence, "ref">[] };

function measured(key: MetricKey, rows: MetricRow[], range: Range, subject: string): Omit<Evidence, "ref"> {
  const { value, sample } = computeMetric(key, rows);
  return {
    type: "measured",
    statement: `${subject}: ${METRICS[key].label} was ${formatMetric(key, value)} from ${formatDate(range.from)} to ${formatDate(range.to)}`,
    metric: { key, value, sample, from: range.from, to: range.to },
  };
}

/**
 * Explainable checks, one finding per campaign (the first that applies, most serious first).
 * `spendAtStakeMinor` estimates the money gap against the comparison; it is used only for ranking.
 */
export function findProblems(
  campaigns: CampaignData[],
  primary: PrimaryMetric,
  range: Range,
  previous: Range,
): Finding[] {
  const result: MetricKey = primary === "cpl" ? "leads" : "customers";
  const direction = METRICS[primary].better === "up" ? "increase" : "decrease";
  const drafts: Draft[] = [];

  for (const campaign of campaigns) {
    const rows = campaign.current;
    const spend = num("spend", rows) ?? 0;
    if (spend <= 0) continue;

    const rest = campaigns.filter((c) => c.id !== campaign.id).flatMap((c) => c.current);
    const peers = campaigns
      .filter((c) => c.id !== campaign.id && c.channel === campaign.channel)
      .flatMap((c) => c.current);
    const name = campaign.name;
    const scope = {
      level: "campaign" as const,
      campaignId: campaign.id,
      campaignName: name,
      channel: campaign.channel,
    };
    const spendEvidence = measured("spend", rows, range, name);

    const mine = computeMetric(primary, rows);
    const others = computeMetric(primary, rest);
    const before = computeMetric(primary, campaign.previous);
    const enough = mine.value !== null && mine.sample >= MIN_SAMPLE[primary];
    const comparable = others.value !== null && others.value > 0 && others.sample >= MIN_SAMPLE[primary];

    // 1. Money going out, nothing coming back.
    if (num(result, rows) === 0 && spend >= THRESHOLDS.noResultSpendMinor) {
      drafts.push({
        rule: "no_result",
        title: `${name} spent ${formatInr(spend)} with no ${METRICS[result].label.toLowerCase()}`,
        explanation: `Flagged because spend is at least ${formatInr(THRESHOLDS.noResultSpendMinor)} and ${METRICS[result].label.toLowerCase()} are zero.`,
        // Judged account-wide: if the campaign is paused it produces no data of its own.
        scope: { ...scope, level: "client" },
        metricKey: primary,
        direction,
        spendAtStakeMinor: spend,
        strength: strengthFor(num("clicks", rows) ?? 0, MIN_SAMPLE.cpc),
        evidence: [spendEvidence, measured(result, rows, range, name), measured("clicks", rows, range, name)],
      });
      continue;
    }

    // 2. Much worse than the rest of the account.
    if (enough && comparable) {
      const ratio = mine.value! / others.value!;
      const worse = primary === "roas" ? ratio < THRESHOLDS.costBetterBy : ratio > THRESHOLDS.costWorseBy;
      if (worse) {
        drafts.push({
          rule: "high_cost",
          title: `${name} is underperforming on ${METRICS[primary].label}`,
          explanation: `Flagged because ${METRICS[primary].label} is ${formatMetric(primary, mine.value)} against ${formatMetric(primary, others.value)} for all other campaigns.`,
          scope,
          metricKey: primary,
          direction,
          spendAtStakeMinor: Math.round(spend * (primary === "roas" ? 1 - ratio : 1 - 1 / ratio)),
          strength: strengthFor(mine.sample, MIN_SAMPLE[primary]),
          evidence: [
            spendEvidence,
            measured(primary, rows, range, name),
            measured(primary, rest, range, "All other campaigns"),
          ],
        });
        continue;
      }
    }

    // 3. Worse than its own previous period.
    if (enough && before.value !== null && before.value > 0 && before.sample >= MIN_SAMPLE[primary]) {
      const ratio = primary === "roas" ? before.value / mine.value! : mine.value! / before.value;
      if (ratio > THRESHOLDS.worseningBy) {
        drafts.push({
          rule: "worsening",
          title: `${name} has worsened on ${METRICS[primary].label}`,
          explanation: `Flagged because ${METRICS[primary].label} moved from ${formatMetric(primary, before.value)} to ${formatMetric(primary, mine.value)} against the previous period.`,
          scope,
          metricKey: primary,
          direction,
          spendAtStakeMinor: Math.round(spend * (1 - 1 / ratio)),
          strength: strengthFor(Math.min(mine.sample, before.sample), MIN_SAMPLE[primary]),
          evidence: [
            spendEvidence,
            measured(primary, rows, range, name),
            measured(primary, campaign.previous, previous, name),
          ],
        });
        continue;
      }
    }

    // 4. Clicks that don't turn into results.
    const clicks = num("clicks", rows) ?? 0;
    const restClicks = num("clicks", rest) ?? 0;
    const results = num(result, rows);
    const restResults = num(result, rest);
    if (clicks >= MIN_SAMPLE.cvr && restClicks >= MIN_SAMPLE.cvr && results !== null && restResults) {
      const ratio = results / clicks / (restResults / restClicks);
      if (ratio < THRESHOLDS.conversionBelow) {
        drafts.push({
          rule: "low_conversion",
          title: `${name} gets clicks that rarely become ${METRICS[result].label.toLowerCase()}`,
          explanation: `Flagged because its share of clicks becoming ${METRICS[result].label.toLowerCase()} is less than half that of other campaigns.`,
          scope,
          metricKey: primary,
          direction,
          spendAtStakeMinor: Math.round(spend * (1 - ratio)),
          strength: strengthFor(clicks, MIN_SAMPLE.cvr),
          evidence: [spendEvidence, measured("clicks", rows, range, name), measured(result, rows, range, name)],
        });
        continue;
      }
    }

    // 5. Ad shown but ignored, compared within the same channel.
    const ctr = computeMetric("ctr", rows);
    const peerCtr = computeMetric("ctr", peers);
    if (ctr.value !== null && ctr.sample >= MIN_SAMPLE.ctr && peerCtr.value && peerCtr.sample >= MIN_SAMPLE.ctr) {
      const ratio = ctr.value / peerCtr.value;
      if (ratio < THRESHOLDS.ctrBelow) {
        drafts.push({
          rule: "low_ctr",
          title: `${name} has a weak click-through rate`,
          explanation: `Flagged because CTR is ${formatMetric("ctr", ctr.value)} against ${formatMetric("ctr", peerCtr.value)} for other ${CHANNEL_LABELS[campaign.channel]} campaigns.`,
          scope,
          metricKey: "ctr",
          direction: "increase",
          spendAtStakeMinor: Math.round(spend * (1 - ratio)),
          strength: strengthFor(ctr.sample, MIN_SAMPLE.ctr),
          evidence: [
            spendEvidence,
            measured("ctr", rows, range, name),
            measured("ctr", peers, range, `Other ${CHANNEL_LABELS[campaign.channel]} campaigns`),
          ],
        });
        continue;
      }
    }

    // 6. Doing notably well: a candidate for more budget.
    if (enough && comparable) {
      const ratio = primary === "roas" ? others.value! / mine.value! : mine.value! / others.value!;
      if (ratio < THRESHOLDS.costBetterBy) {
        drafts.push({
          rule: "opportunity",
          title: `${name} is outperforming and may take more budget`,
          explanation: `Highlighted because ${METRICS[primary].label} is ${formatMetric(primary, mine.value)} against ${formatMetric(primary, others.value)} for all other campaigns.`,
          scope,
          metricKey: primary,
          direction,
          spendAtStakeMinor: Math.round(spend * (1 - ratio)),
          strength: strengthFor(mine.sample, MIN_SAMPLE[primary]),
          evidence: [
            spendEvidence,
            measured(primary, rows, range, name),
            measured(primary, rest, range, "All other campaigns"),
          ],
        });
      }
    }
  }

  let evidenceNumber = 0;
  return drafts
    .sort((a, b) => b.spendAtStakeMinor - a.spendAtStakeMinor)
    .slice(0, MAX_FINDINGS)
    .map((draft, i) => ({
      ...draft,
      ref: `F${i + 1}`,
      evidence: draft.evidence.map((e) => ({ ...e, ref: `E${++evidenceNumber}` })),
    }));
}
