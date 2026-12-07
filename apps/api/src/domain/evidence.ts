import { z } from "zod";
import { METRIC_KEYS, type Evidence, type Finding, type PrimaryMetric, type Recommendation } from "@ami/shared";
import { METRICS } from "@ami/shared";

/** The only shape an advisor (AI or rule-based) may return. No numeric fields, by design. */
export const advisorOutputSchema = z.object({
  recommendations: z.array(
    z.object({
      findingRef: z.string().nullable(),
      kind: z.enum(["optimisation", "experiment"]),
      title: z.string(),
      action: z.string(),
      reasoning: z.string(),
      effort: z.enum(["low", "medium", "high"]),
      metricKey: z.enum(METRIC_KEYS),
      evidenceRefs: z.array(z.string()),
      hypotheses: z.array(z.string()),
    }),
  ),
  dataGaps: z.array(z.string()),
});
export type AdvisorOutput = z.infer<typeof advisorOutputSchema>;

export type ValidRecommendation = Pick<
  Recommendation,
  | "kind"
  | "title"
  | "action"
  | "reasoning"
  | "effort"
  | "scope"
  | "metricKey"
  | "direction"
  | "strength"
  | "spendAtStakeMinor"
  | "evidence"
>;

/** Industry terms that contain digits but are not figures. */
const ALLOWED_TERMS = ["GA4", "B2B", "B2C", "D2C"];

export function containsFigure(text: string, allowedNames: string[]): boolean {
  let rest = text;
  for (const term of [...allowedNames, ...ALLOWED_TERMS].sort((a, b) => b.length - a.length)) {
    if (term) rest = rest.split(term).join(" ");
  }
  return /[\d₹%]/.test(rest);
}

export interface ValidationContext {
  findings: Finding[];
  sources: Evidence[];
  primary: PrimaryMetric;
  campaignNames: string[];
}

export function validateRecommendations(output: AdvisorOutput, context: ValidationContext) {
  const evidenceByRef = new Map<string, Evidence>(
    [...context.findings.flatMap((f) => f.evidence), ...context.sources].map((e) => [e.ref, e]),
  );
  const findingByRef = new Map(context.findings.map((f) => [f.ref, f]));
  const accepted: ValidRecommendation[] = [];
  const rejected: { title: string; reason: string }[] = [];

  for (const item of output.recommendations) {
    const reject = (reason: string) => rejected.push({ title: item.title, reason });

    const finding = item.findingRef ? findingByRef.get(item.findingRef) : undefined;
    if (item.findingRef && !finding) {
      reject("Cites a finding that does not exist");
      continue;
    }
    const refs = [...new Set(item.evidenceRefs)];
    if (refs.some((ref) => !evidenceByRef.has(ref))) {
      reject("Cites evidence that does not exist");
      continue;
    }
    const cited = refs.map((ref) => evidenceByRef.get(ref)!);
    if (item.kind === "optimisation" && !cited.some((e) => e.type === "measured")) {
      reject("An optimisation needs measured evidence");
      continue;
    }
    if (!cited.some((e) => e.type === "measured" || e.type === "sourced")) {
      reject("Needs measured or sourced evidence");
      continue;
    }
    if (finding && !finding.evidence.some((e) => refs.includes(e.ref))) {
      reject("Evidence does not match the finding it addresses");
      continue;
    }
    const text = [item.title, item.action, item.reasoning, ...item.hypotheses];
    if (text.some((t) => containsFigure(t, context.campaignNames))) {
      reject("Text contains typed figures");
      continue;
    }

    const metricKey = finding?.metricKey ?? item.metricKey;
    accepted.push({
      kind: item.kind,
      title: item.title,
      action: item.action,
      reasoning: item.reasoning,
      effort: item.effort,
      // Scope, metric, strength and money at stake come from the backend, never the advisor.
      scope: finding?.scope ?? { level: "client" },
      metricKey,
      direction: finding?.direction ?? (METRICS[metricKey].better === "down" ? "decrease" : "increase"),
      strength: finding && cited.some((e) => e.type === "measured") ? finding.strength : "limited",
      spendAtStakeMinor: finding?.spendAtStakeMinor ?? 0,
      evidence: [
        ...cited,
        ...item.hypotheses.map((statement, i) => ({ ref: `H${i + 1}`, type: "hypothesis" as const, statement })),
      ],
    });
  }

  const strengthOrder = { strong: 0, moderate: 1, limited: 2 };
  const effortOrder = { low: 0, medium: 1, high: 2 };
  accepted.sort(
    (a, b) =>
      b.spendAtStakeMinor - a.spendAtStakeMinor ||
      strengthOrder[a.strength] - strengthOrder[b.strength] ||
      effortOrder[a.effort] - effortOrder[b.effort],
  );
  return { accepted, rejected };
}
