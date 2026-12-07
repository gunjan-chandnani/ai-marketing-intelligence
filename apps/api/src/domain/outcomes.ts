import type { MetricKey, PeriodValue, Verdict } from "@ami/shared";
import { addDays, diffDays } from "./dates.ts";
import { MIN_COVERAGE, MIN_SAMPLE, percentChange } from "./metrics.ts";

export const MIN_REVIEW_DAYS = 7;
export const MAX_REVIEW_DAYS = 90;

/**
 * Review period: startDate up to the day before reviewDate.
 * Baseline: the same length just before startDate, or ending at the newest data if that is earlier.
 */
export function decisionPeriods(startDate: string, reviewDate: string, latestDataDate: string) {
  const days = diffDays(startDate, reviewDate);
  const dayBefore = addDays(startDate, -1);
  const baselineEnd = dayBefore < latestDataDate ? dayBefore : latestDataDate;
  return {
    days,
    baseline: { from: addDays(baselineEnd, -(days - 1)), to: baselineEnd },
    review: { from: startDate, to: addDays(reviewDate, -1) },
  };
}

export interface OutcomeInput {
  metricKey: MetricKey;
  direction: "increase" | "decrease";
  targetValue: number;
  baseline: PeriodValue;
  review: PeriodValue;
  latestDataDate: string | null;
  /** Share of days in each period that have any data. */
  baselineCoverage?: number;
  reviewCoverage?: number;
}

export function evaluateOutcome(input: OutcomeInput): {
  verdict: Verdict;
  changePct: number | null;
  inconclusiveReason?: string;
} {
  const { metricKey, direction, targetValue, baseline, review, latestDataDate } = input;
  const changePct = percentChange(review.value, baseline.value);
  const inconclusive = (inconclusiveReason: string) => ({
    verdict: "inconclusive" as const,
    changePct,
    inconclusiveReason,
  });

  if (!latestDataDate || latestDataDate < review.to) return inconclusive("Data for the review period is incomplete");
  if ((input.baselineCoverage ?? 1) < MIN_COVERAGE) return inconclusive("Data is missing for part of the baseline period");
  if ((input.reviewCoverage ?? 1) < MIN_COVERAGE) return inconclusive("Data is missing for part of the review period");
  if (baseline.value === null) return inconclusive("There is no baseline value to compare with");
  if (review.value === null) return inconclusive("The metric cannot be calculated for the review period");
  const minimum = MIN_SAMPLE[metricKey];
  if (baseline.sample < minimum || review.sample < minimum) {
    return inconclusive("Too little data to judge this metric");
  }

  const up = direction === "increase";
  if (up ? review.value >= targetValue : review.value <= targetValue) return { verdict: "met", changePct };
  const moved = up ? review.value > baseline.value : review.value < baseline.value;
  return { verdict: moved ? "partly_met" : "not_met", changePct };
}
