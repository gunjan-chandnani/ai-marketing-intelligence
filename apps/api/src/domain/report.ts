import { z } from "zod";
import type { ReportBlock, ReportCommentary } from "@ami/shared";
import { asHypotheses, evidenceMap, type Rejection, type ValidationContext } from "./evidence.ts";
import { containsFigure } from "./figures.ts";

const block = z.object({
  title: z.string(),
  text: z.string(),
  evidenceRefs: z.array(z.string()),
  hypotheses: z.array(z.string()),
});

export const SECTIONS = ["summary", "channelAnalysis", "campaignAnalysis", "opportunities", "nextSteps"] as const;

export const reportOutputSchema = z.object({
  summary: z.array(block),
  channelAnalysis: z.array(block),
  campaignAnalysis: z.array(block),
  opportunities: z.array(block),
  nextSteps: z.array(block),
  dataGaps: z.array(z.string()),
});
export type ReportOutput = z.infer<typeof reportOutputSchema>;

/** Every paragraph of commentary must point at real measured or sourced evidence. */
export function validateReport(output: ReportOutput, context: ValidationContext) {
  const byRef = evidenceMap(context);
  const rejected: Rejection[] = [];
  const commentary = {} as ReportCommentary;

  for (const section of SECTIONS) {
    commentary[section] = output[section].slice(0, 8).flatMap((item): ReportBlock[] => {
      const reject = (reason: string) => {
        rejected.push({ title: item.title, reason });
        return [];
      };
      const refs = [...new Set(item.evidenceRefs)];
      if (!refs.length) return reject("Needs measured or sourced evidence");
      if (refs.some((ref) => !byRef.has(ref))) return reject("Cites evidence that does not exist");
      if ([item.title, item.text, ...item.hypotheses].some((t) => containsFigure(t, context.campaignNames))) {
        return reject("Text states a figure or quantity");
      }
      return [
        {
          title: item.title,
          text: item.text,
          evidence: [...refs.map((ref) => byRef.get(ref)!), ...asHypotheses(item.hypotheses)],
        },
      ];
    });
  }
  return { commentary, rejected };
}
