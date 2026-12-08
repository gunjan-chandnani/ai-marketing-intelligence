import type { Channel, MetricKey } from "./metrics.ts";
import type { ClientInput } from "./schemas.ts";

export interface Me {
  user: { name: string; email: string };
  organization: { name: string };
  readOnly: boolean;
  /** null when AI is off. `sampleOnly` means real clients' data is never sent to the vendor. */
  ai: { name: string; sampleOnly: boolean } | null;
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
  /** Latest 30 days of data, for the agency's portfolio view. */
  snapshot: { spend: number | null; primary: number | null; primaryChangePct: number | null } | null;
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
  steps: string[];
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

export type JobType = "advisor" | "personas" | "report";

export interface Job {
  type: JobType;
  id: string;
  status: "queued" | "running" | "succeeded" | "failed";
  error?: string;
  result?: { created: number; rejected: number; generatedBy: "ai" | "rules"; dataGaps: string[]; reportId?: string };
}

export const AGE_RANGES = ["Unknown", "18-24", "25-34", "35-44", "45-54", "55+"] as const;

export interface PersonaPoint {
  text: string;
  basis: "sourced" | "hypothesis";
  sources: { statement: string; statedBy: string }[];
}

export interface PersonaContent {
  name: string;
  summary: string;
  ageRange: (typeof AGE_RANGES)[number];
  characteristics: PersonaPoint[];
  painPoints: PersonaPoint[];
  interests: PersonaPoint[];
  motivations: PersonaPoint[];
  /** `measured` is written by the backend and exists only where the account has data for the channel. */
  channels: { channel: Channel; reason: string; measured?: string }[];
  messageAngles: string[];
  validationSteps: string[];
}

export interface Persona extends PersonaContent {
  id: string;
  generatedBy: "ai" | "rules" | "sample";
  createdAt: string;
}

export interface ReportBlock {
  title: string;
  text: string;
  evidence: Evidence[];
}

export interface ReportCommentary {
  summary: ReportBlock[];
  channelAnalysis: ReportBlock[];
  campaignAnalysis: ReportBlock[];
  opportunities: ReportBlock[];
  nextSteps: ReportBlock[];
}

export interface ChannelPerformance {
  channel: Channel;
  spend: number | null;
  results: number | null;
  spendShare: number | null;
  resultShare: number | null;
  primary: number | null;
  ctr: number | null;
}

export interface BudgetPacing {
  month: string;
  budgetMinor: number;
  spentMinor: number;
  daysElapsed: number;
  daysInMonth: number;
  /** Spend so far divided by the budget share for the days elapsed. 1 means on plan. */
  pace: number;
}

export interface ReportSummary {
  id: string;
  title: string;
  from: string;
  to: string;
  generatedBy: "ai" | "rules";
  createdAt: string;
}

export interface Report extends ReportSummary {
  client: { name: string; industry: string; locations: string; spendIncludesTax: boolean };
  primaryMetric: "cpl" | "cac" | "roas";
  comparable: boolean;
  kpis: ComparedMetric[];
  channels: ChannelPerformance[];
  campaigns: Breakdown[];
  funnel: FunnelStage[];
  trend: { date: string; value: number | null }[];
  budget: BudgetPacing | null;
  commentary: ReportCommentary;
  recommendations: { title: string; action: string; status: string; evidence: Evidence[] }[];
  decisions: { title: string; status: string; verdict?: Verdict; reviewDate: string }[];
  dataGaps: string[];
}
