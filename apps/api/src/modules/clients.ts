import { Router } from "express";
import { clientSchema, sourceSchema, type ClientSummary, type PrimaryMetric, type Source as SourceDto } from "@ami/shared";
import { Client, Decision, Recommendation, Source, type ClientDoc } from "../db/models.ts";
import { addDays, previousRange, todayIn } from "../domain/dates.ts";
import { compareMetric, computeMetric, coverage, MIN_COVERAGE } from "../domain/metrics.ts";
import { notFound, objectId, parse } from "../lib/http.ts";
import { latestDataDate, loadRows } from "./data.ts";
import { createSampleClient } from "./demo.ts";

/** Latest 30 days of data against the 30 before, for the agency's portfolio view. */
async function snapshot(client: ClientDoc, latest: string | null): Promise<ClientSummary["snapshot"]> {
  if (!latest) return null;
  const range = { from: addDays(latest, -29), to: latest };
  const [rows, before] = await Promise.all([
    loadRows(client._id, range),
    loadRows(client._id, previousRange(range.from, range.to)),
  ]);
  const primary = client.profile!.primaryMetric as PrimaryMetric;
  const compared = compareMetric(primary, rows, coverage(before, 30) >= MIN_COVERAGE ? before : []);
  return { spend: computeMetric("spend", rows).value, primary: compared.value, primaryChangePct: compared.changePct };
}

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
    snapshot: await snapshot(client, latest),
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
