import { z } from "zod";
import { AGE_RANGES, CHANNELS, type Channel, type Evidence, type PersonaContent, type PersonaPoint } from "@ami/shared";
import type { Rejection } from "./evidence.ts";
import { containsFigure } from "./figures.ts";

const point = z.object({ text: z.string(), sourceRefs: z.array(z.string()) });

export const personaOutputSchema = z.object({
  personas: z.array(
    z.object({
      name: z.string(),
      summary: z.string(),
      ageRange: z.enum(AGE_RANGES),
      characteristics: z.array(point),
      painPoints: z.array(point),
      interests: z.array(point),
      motivations: z.array(point),
      channels: z.array(z.object({ channel: z.enum(CHANNELS), reason: z.string() })),
      messageAngles: z.array(z.string()),
      validationSteps: z.array(z.string()),
    }),
  ),
  dataGaps: z.array(z.string()),
});
export type PersonaOutput = z.infer<typeof personaOutputSchema>;

export const MAX_PERSONAS = 3;

export interface PersonaContext {
  /** Business profile entries and recorded statements. */
  sourced: Evidence[];
  /** What the campaign data shows per channel, written by the backend. */
  channelFacts: Partial<Record<Channel, string>>;
  allowedNames: string[];
}

/**
 * A persona is a set of claims about people. The model never decides how trustworthy a claim is:
 * it is "sourced" only if it cites a statement that exists, otherwise it is an assumption.
 * Nothing about who customers are is ever "measured", because campaign data does not say that.
 */
export function validatePersonas(output: PersonaOutput, context: PersonaContext) {
  const byRef = new Map(context.sourced.map((e) => [e.ref, e]));
  const clean = (text: string) => !containsFigure(text, context.allowedNames);
  const points = (list: PersonaOutput["personas"][number]["painPoints"]): PersonaPoint[] =>
    list
      .filter((p) => clean(p.text))
      .slice(0, 6)
      .map((p) => {
        const sources = [...new Set(p.sourceRefs)].flatMap((ref) => byRef.get(ref) ?? []);
        return {
          text: p.text,
          basis: sources.length ? "sourced" : "hypothesis",
          sources: sources.map((s) => ({ statement: s.statement, statedBy: s.statedBy ?? "Client" })),
        };
      });

  const accepted: PersonaContent[] = [];
  const rejected: Rejection[] = [];
  for (const persona of output.personas.slice(0, MAX_PERSONAS)) {
    if (!clean(persona.name) || !clean(persona.summary)) {
      rejected.push({ title: persona.name, reason: "Name or summary states a figure or quantity" });
      continue;
    }
    const painPoints = points(persona.painPoints);
    const motivations = points(persona.motivations);
    if (!painPoints.length || !motivations.length) {
      rejected.push({ title: persona.name, reason: "Needs pain points and buying motivations without figures" });
      continue;
    }
    accepted.push({
      name: persona.name,
      summary: persona.summary,
      ageRange: persona.ageRange,
      characteristics: points(persona.characteristics),
      painPoints,
      interests: points(persona.interests),
      motivations,
      channels: persona.channels
        .filter((c) => clean(c.reason))
        .slice(0, 4)
        .map((c) => ({ channel: c.channel, reason: c.reason, measured: context.channelFacts[c.channel] })),
      messageAngles: persona.messageAngles.filter(clean).slice(0, 5),
      validationSteps: persona.validationSteps.filter(clean).slice(0, 5),
    });
  }
  return { accepted, rejected };
}
