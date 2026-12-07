import { Router } from "express";
import { clientSchema, sourceSchema, type ClientSummary, type Source as SourceDto } from "@ami/shared";
import { Client, Decision, Recommendation, Source, type ClientDoc } from "../db/models.ts";
import { todayIn } from "../domain/dates.ts";
import { notFound, objectId, parse } from "../lib/http.ts";
import { latestDataDate } from "./data.ts";
import { createSampleClient } from "./demo.ts";

async function summarise(client: ClientDoc): Promise<ClientSummary> {
  const [latest, openRecommendations, reviewsDue] = await Promise.all([
    latestDataDate(client._id),
    Recommendation.countDocuments({ clientId: client._id, status: "new" }),
    Decision.countDocuments({
      clientId: client._id,
      status: "active",
      reviewDate: { $lte: todayIn(client.timezone) },
    }),
  ]);
  return {
    id: String(client._id),
    name: client.name,
    isDemo: client.isDemo,
    spendIncludesTax: client.spendIncludesTax,
    profile: client.profile as ClientSummary["profile"],
    latestDataDate: latest,
    openRecommendations,
    reviewsDue,
  };
}

export const clientsRouter = Router();

clientsRouter.get("/", async (_req, res) => {
  const clients = await Client.find({ orgId: res.locals.auth.orgId, status: "active" }).sort({ name: 1 }).lean();
  res.json(await Promise.all(clients.map((c) => summarise(c as unknown as ClientDoc))));
});

clientsRouter.post("/", async (req, res) => {
  const input = parse(clientSchema, req.body);
  const client = await Client.create({ ...input, orgId: res.locals.auth.orgId });
  res.status(201).json({ id: client.id });
});

clientsRouter.post("/sample", async (_req, res) => {
  const client = await createSampleClient(res.locals.auth.orgId);
  res.status(201).json({ id: client.id });
});

/** Routes under /clients/:clientId, after the tenancy check. */
export const clientRouter = Router({ mergeParams: true });

clientRouter.get("/", async (_req, res) => {
  res.json(await summarise(res.locals.client));
});

clientRouter.patch("/", async (req, res) => {
  const input = parse(clientSchema, req.body);
  await Client.updateOne({ _id: res.locals.client._id }, input);
  res.json({ ok: true });
});

clientRouter.post("/archive", async (_req, res) => {
  await Client.updateOne({ _id: res.locals.client._id }, { status: "archived" });
  res.json({ ok: true });
});

clientRouter.get("/sources", async (_req, res) => {
  const sources = await Source.find({ clientId: res.locals.client._id }).sort({ statedOn: -1 }).lean();
  res.json(
    sources.map(
      (s): SourceDto => ({
        id: String(s._id),
        kind: s.kind as SourceDto["kind"],
        title: s.title!,
        quote: s.quote!,
        url: s.url ?? undefined,
        statedBy: s.statedBy,
        statedOn: s.statedOn!,
      }),
    ),
  );
});

clientRouter.post("/sources", async (req, res) => {
  const input = parse(sourceSchema, req.body);
  const source = await Source.create({ ...input, orgId: res.locals.auth.orgId, clientId: res.locals.client._id });
  res.status(201).json({ id: source.id });
});

clientRouter.delete("/sources/:id", async (req, res) => {
  const result = await Source.deleteOne({ _id: objectId(req.params.id), clientId: res.locals.client._id });
  if (!result.deletedCount) throw notFound();
  res.json({ ok: true });
});
