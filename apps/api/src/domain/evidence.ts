import { z } from "zod";
import { METRIC_KEYS, METRICS, type Evidence, type Finding, type Recommendation } from "@ami/shared";
import { containsFigure } from "./figures.ts";

/** The only shape an advisor (AI or rule-based) may return. No numeric fields, by design. */
export const advisorOutputSchema = z.object({
  recommendations: z.array(
    z.object({
      findingRef: z.string().nullable(),
      kind: z.enum(["optimisation", "experiment"]),
      title: z.string(),
      action: z.string(),
      steps: z.array(z.string()),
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
  | "steps"
  | "reasoning"
  | "effort"
  | "scope"
  | "metricKey"
  | "direction"
  | "strength"
  | "spendAtStakeMinor"
  | "evidence"
> & { rule?: Finding["rule"] };

export interface ValidationContext {
  findings: Finding[];
  /** Account-level measurements and sourced statements that any recommendation may cite. */
  evidence: Evidence[];
  campaignNames: string[];
}

export interface Rejection {
  title: string;
  reason: string;
}

export const evidenceMap = (context: Pick<ValidationContext, "findings" | "evidence">) =>
  new Map<string, Evidence>([...context.findings.flatMap((f) => f.evidence), ...context.evidence].map((e) => [e.ref, e]));

export const asHypotheses = (statements: string[]): Evidence[] =>
  statements.map((statement, i) => ({ ref: `H${i + 1}`, type: "hypothesis", statement }));

export function validateRecommendations(output: AdvisorOutput, context: ValidationContext) {
  const byRef = evidenceMap(context);
  const findingByRef = new Map(context.findings.map((f) => [f.ref, f]));
  const accepted: ValidRecommendation[] = [];
  const rejected: Rejection[] = [];
  const used = new Set<string>();

  for (const item of output.recommendations) {
    const reject = (reason: string) => rejected.push({ title: item.title, reason });

    const finding = item.findingRef ? findingByRef.get(item.findingRef) : undefined;
    if (item.findingRef && !finding) {
      reject("Cites a finding that does not exist");
      continue;
    }
    if (finding && used.has(finding.ref)) {
      reject("Repeats a finding already addressed");
      continue;
    }
    const refs = [...new Set(item.evidenceRefs)];
    if (refs.some((ref) => !byRef.has(ref))) {
      reject("Cites evidence that does not exist");
      continue;
    }
    const cited = refs.map((ref) => byRef.get(ref)!);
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
    const text = [item.title, item.action, item.reasoning, ...item.steps, ...item.hypotheses];
    if (text.some((t) => containsFigure(t, context.campaignNames))) {
      reject("Text states a figure or quantity");
      continue;
    }

    if (finding) used.add(finding.ref);
    const metricKey = finding?.metricKey ?? item.metricKey;
    accepted.push({
      kind: item.kind,
      title: item.title,
      action: item.action,
      steps: item.steps.slice(0, 6),
      reasoning: item.reasoning,
      effort: item.effort,
      rule: finding?.rule,
      // Scope, metric, strength and money at stake come from the backend, never the advisor.
      scope: finding?.scope ?? { level: "client" },
      metricKey,
      direction: finding?.direction ?? (METRICS[metricKey].better === "down" ? "decrease" : "increase"),
      strength: finding && cited.some((e) => e.type === "measured") ? finding.strength : "limited",
      spendAtStakeMinor: finding?.spendAtStakeMinor ?? 0,
      evidence: [...cited, ...asHypotheses(item.hypotheses)],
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
