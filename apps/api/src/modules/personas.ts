import { Router } from "express";
import { CHANNEL_LABELS, formatDate, METRICS, type Channel, type Persona as PersonaDto, type PersonaContent } from "@ami/shared";
import { AiError, type Generator } from "../ai/claude.ts";
import { PERSONA_PROMPT } from "../ai/prompts.ts";
import { rulePersonas } from "../ai/rules.ts";
import { Client, Persona, type ClientDoc, type Id } from "../db/models.ts";
import { RESULT_METRIC } from "../domain/performance.ts";
import { personaOutputSchema, validatePersonas } from "../domain/personas.ts";
import { notFound, objectId } from "../lib/http.ts";
import { runTask, type JobRef } from "./ai-task.ts";
import { buildContext, percent, promptData, type Context } from "./context.ts";

/** What the account's data says about each channel: performance, never who the people are. */
export function channelFacts(context: Context): Partial<Record<Channel, string>> {
  const result = METRICS[RESULT_METRIC[context.primary]].label.toLowerCase();
  return Object.fromEntries(
    context.channels.map((c) => [
      c.channel,
      `${CHANNEL_LABELS[c.channel]} took ${percent(c.spendShare)} of spend and brought ${percent(c.resultShare)} of ${result} ` +
        `(${formatDate(context.range.from)} to ${formatDate(context.range.to)})`,
    ]),
  );
}

export const savePersonas = (
  tenant: { orgId: Id; clientId: Id },
  personas: PersonaContent[],
  generatedBy: PersonaDto["generatedBy"],
) => Persona.insertMany(personas.map((content) => ({ ...tenant, generatedBy, content })));

export async function runPersonas(generator: Generator | null, job: JobRef) {
  const client = (await Client.findById(job.clientId).lean()) as unknown as ClientDoc;
  const context = await buildContext(client, {});
  if (!context.sourced.length) {
    throw new AiError("Describe the business in Profile & sources first, so there is something to build from");
  }

  const result = await runTask({
    generator,
    job,
    name: "personas",
    system: PERSONA_PROMPT,
    data: { ...promptData(context), findings: undefined },
    schema: personaOutputSchema,
    fallback: () => rulePersonas(context.sourced, context.channels.map((c) => c.channel)),
    check: (output) => {
      const { accepted, rejected } = validatePersonas(output, {
        sourced: context.sourced,
        channelFacts: channelFacts(context),
        allowedNames: context.allowedNames,
      });
      return { value: accepted, accepted: accepted.length, rejected };
    },
  });
  if (!result.value.length) throw new AiError("No persona passed the evidence checks. Your existing personas are unchanged");

  // Add the new set before removing the old one, so a failure never leaves the client with none.
  const created = await savePersonas({ orgId: job.orgId, clientId: client._id }, result.value, result.generatedBy);
  await Persona.deleteMany({ clientId: client._id, _id: { $nin: created.map((p) => p._id) } });
  return {
    created: created.length,
    rejected: result.rejected.length,
    generatedBy: result.generatedBy,
    dataGaps: result.output.dataGaps,
  };
}

export const personasRouter = Router({ mergeParams: true });

personasRouter.get("/", async (_req, res) => {
  const list = await Persona.find({ clientId: res.locals.client._id }).sort({ _id: 1 }).lean();
  res.json(
    list.map(
      (p) =>
        ({
          ...(p.content as PersonaContent),
          id: String(p._id),
          generatedBy: p.generatedBy,
          createdAt: (p as { createdAt?: Date }).createdAt?.toISOString(),
        }) as PersonaDto,
    ),
  );
});

personasRouter.delete("/:id", async (req, res) => {
  const result = await Persona.deleteOne({ _id: objectId(req.params.id), clientId: res.locals.client._id });
  if (!result.deletedCount) throw notFound();
  res.json({ ok: true });
});
