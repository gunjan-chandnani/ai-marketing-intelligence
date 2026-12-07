import type { Channel, MetricKey } from "./metrics.ts";
import type { ClientInput } from "./schemas.ts";

export interface Me {
  user: { name: string; email: string };
  organization: { name: string };
  readOnly: boolean;
  aiEnabled: boolean;
}

export interface MetricValue {
  key: MetricKey;
  value: number | null;
  sample: number;
  reason?: "NOT_TRACKED" | "ZERO_DENOMINATOR";
}

export interface ComparedMetric extends MetricValue {
  previous: number | null;
  changePct: number | null;
}

export interface Range {
  from: string;
  to: string;
}

export interface ClientSummary extends ClientInput {
  id: string;
  isDemo: boolean;
  latestDataDate: string | null;
  openRecommendations: number;
  reviewsDue: number;
}

export interface Breakdown {
  id: string;
  name: string;
  channel: Channel;
  metrics: Record<MetricKey, MetricValue>;
}

export interface FunnelStage {
  key: MetricKey;
  value: number | null;
  rateFromPrevious: number | null;
}

export type EvidenceType = "measured" | "sourced" | "hypothesis";

export interface Evidence {
  ref: string;
  type: EvidenceType;
  statement: string;
  metric?: { key: MetricKey; value: number | null; from: string; to: string; sample: number };
  url?: string;
  statedBy?: string;
  statedOn?: string;
}

export type Strength = "strong" | "moderate" | "limited";

export interface Scope {
  level: "client" | "campaign";
  campaignId?: string;
  campaignName?: string;
  channel?: Channel;
}

export interface Finding {
  ref: string;
  rule: "no_result" | "high_cost" | "worsening" | "low_conversion" | "low_ctr" | "opportunity";
  title: string;
  explanation: string;
  scope: Scope;
  metricKey: MetricKey;
  direction: "increase" | "decrease";
  spendAtStakeMinor: number;
  strength: Strength;
  evidence: Evidence[];
}

export interface Recommendation {
  id: string;
  kind: "optimisation" | "experiment";
  title: string;
  action: string;
  reasoning: string;
  scope: Scope;
  metricKey: MetricKey;
  direction: "increase" | "decrease";
  effort: "low" | "medium" | "high";
  strength: Strength;
  spendAtStakeMinor: number;
  evidence: Evidence[];
  status: "new" | "accepted" | "dismissed" | "superseded";
  generatedBy: "ai" | "rules";
  dismissReason?: string;
  createdAt: string;
}

export interface PeriodValue {
  value: number | null;
  sample: number;
  from: string;
  to: string;
}

export type Verdict = "met" | "partly_met" | "not_met" | "inconclusive";

export interface Decision {
  id: string;
  recommendationId?: string;
  title: string;
  hypothesis: string;
  scope: Scope;
  metricKey: MetricKey;
  direction: "increase" | "decrease";
  targetValue: number;
  baseline: PeriodValue;
  startDate: string;
  reviewDate: string;
  status: "active" | "reviewed" | "abandoned";
  due: boolean;
  outcome?: PeriodValue & {
    changePct: number | null;
    verdict: Verdict;
    inconclusiveReason?: string;
    confounders: string[];
    notes: string;
    reviewedAt: string;
  };
}

export interface Source {
  id: string;
  kind: "client_statement" | "web";
  title: string;
  quote: string;
  url?: string;
  statedBy: string;
  statedOn: string;
}

export interface Job {
  id: string;
  status: "queued" | "running" | "succeeded" | "failed";
  error?: string;
  result?: { created: number; rejected: number; generatedBy: "ai" | "rules"; dataGaps: string[] };
}
