import type { Id } from "../db/models.ts";
import { Router } from "express";
import { importMappingSchema, importUploadSchema } from "@ami/shared";
import { Campaign, Import, MetricDaily } from "../db/models.ts";
import { buildRecords, normalise, readCsv, suggestMapping, type ImportRecord } from "../domain/csv.ts";
import { computeAll } from "../domain/metrics.ts";
import { ApiError, notFound, objectId, parse } from "../lib/http.ts";

/**
 * Finds the stored campaign a row belongs to. A file may identify campaigns by ID or only by name,
 * and the same campaign must be recognised either way, or its spend would be counted twice.
 */
async function resolveCampaign(orgId: Id, clientId: Id, record: ImportRecord) {
  const { channel, externalId, name } = record;
  const nameKey = normalise(name).slice(0, 200);
  let campaign;
  if (externalId) {
    campaign =
      (await Campaign.findOne({ clientId, channel, externalId })) ??
      (await Campaign.findOne({ clientId, channel, nameKey, externalId: null }));
  } else {
    const matches = await Campaign.find({ clientId, channel, nameKey }).limit(2);
    if (matches.length > 1) {
      throw new ApiError(
        400,
        "AMBIGUOUS_CAMPAIGN",
        `Several campaigns are named "${name}". Map the campaign ID column so they can be told apart.`,
      );
    }
    campaign = matches[0];
  }
  if (!campaign) {
    return Campaign.create({ orgId, clientId, channel, name, nameKey, externalId, key: externalId ?? nameKey });
  }
  campaign.set({ name, nameKey, ...(externalId ? { externalId, key: externalId } : {}) });
  return campaign.save();
}

/**
 * Upsert by campaign and day, setting only the mapped columns. Re-importing a file changes nothing,
 * and a second file (say, leads from a CRM) adds columns without wiping the ad data.
 */
export async function saveRecords(orgId: Id, clientId: Id, records: ImportRecord[]) {
  const campaigns = new Map<string, string>();
  for (const record of records) {
    const key = JSON.stringify([record.channel, record.key]);
    if (!campaigns.has(key)) campaigns.set(key, (await resolveCampaign(orgId, clientId, record)).id);
  }
  for (let i = 0; i < records.length; i += 1000) {
    await MetricDaily.bulkWrite(
      records.slice(i, i + 1000).map((r) => ({
        updateOne: {
          filter: { campaignId: campaigns.get(JSON.stringify([r.channel, r.key])), date: r.date },
          update: { $set: r.values, $setOnInsert: { orgId, clientId } },
          upsert: true,
        },
      })) as Parameters<typeof MetricDaily.bulkWrite>[0],
    );
  }
}

export const importsRouter = Router({ mergeParams: true });

async function findUpload(clientId: Id, id: unknown) {
  const upload = await Import.findOne({ _id: objectId(id), clientId });
  if (!upload) throw notFound();
  if (upload.status !== "uploaded" || !upload.rawCsv) {
    throw new ApiError(409, "ALREADY_IMPORTED", "This file has already been imported");
  }
  return upload;
}

importsRouter.get("/", async (_req, res) => {
  const imports = await Import.find({ clientId: res.locals.client._id, status: "done" })
    .select("-rawCsv")
    .sort({ createdAt: -1 })
    .limit(20)
    .lean();
  res.json(
    imports.map((i) => ({
      id: String(i._id),
      filename: i.filename,
      rowCount: i.rowCount,
      savedDays: i.savedDays,
      errorCount: i.errorCount,
      createdAt: i.createdAt,
    })),
  );
});

importsRouter.post("/", async (req, res) => {
  const input = parse(importUploadSchema, req.body);
  let file: ReturnType<typeof readCsv>;
  try {
    file = readCsv(input.csv);
  } catch {
    throw new ApiError(400, "UNREADABLE_CSV", "This file could not be read as CSV");
  }
  if (!file.rows.length) throw new ApiError(400, "EMPTY_CSV", "The file has no data rows");

  // Only one unfinished upload is kept per client.
  await Import.deleteMany({ clientId: res.locals.client._id, status: "uploaded" });
  const upload = await Import.create({
    orgId: res.locals.auth.orgId,
    clientId: res.locals.client._id,
    filename: input.filename,
    rawCsv: input.csv,
  });
  res.status(201).json({
    id: upload.id,
    headers: file.headers,
    sampleRows: file.rows.slice(0, 5),
    rowCount: file.rows.length,
    suggestedMapping: suggestMapping(file.headers),
  });
});

importsRouter.post("/:id/preview", async (req, res) => {
  const options = parse(importMappingSchema, req.body);
  const upload = await findUpload(res.locals.client._id, req.params.id);
  const { records, errors, errorCount, rowCount } = buildRecords(upload.rawCsv!, options);
  const dates = records.map((r) => r.date).sort();
  const totals = computeAll(records.map((r) => r.values));
  const existing = await Campaign.find({ clientId: res.locals.client._id }).select("name nameKey channel").lean();
  const clashes = new Set(
    records
      .filter((r) => {
        const same = existing.filter((c) => c.nameKey === normalise(r.name));
        return same.length > 0 && !same.some((c) => c.channel === r.channel);
      })
      .map((r) => r.name),
  );
  const warnings = clashes.size
    ? [
        `Already imported under a different channel: ${[...clashes].slice(0, 5).join(", ")}. Importing would count these separately, so check the channel setting.`,
      ]
    : [];
  res.json({
    warnings,
    rowCount,
    savedDays: records.length,
    campaigns: new Set(records.map((r) => `${r.channel}/${r.key}`)).size,
    from: dates[0] ?? null,
    to: dates.at(-1) ?? null,
    totals: [totals.spend, totals.impressions, totals.clicks, totals.leads, totals.customers, totals.revenue],
    errors,
    errorCount,
  });
});

importsRouter.post("/:id/commit", async (req, res) => {
  const options = parse(importMappingSchema, req.body);
  const clientId = res.locals.client._id;
  const upload = await findUpload(clientId, req.params.id);
  const { records, errorCount, errors, rowCount } = buildRecords(upload.rawCsv!, options);
  if (!records.length) {
    throw new ApiError(400, "NOTHING_TO_IMPORT", errors[0]?.message ?? "No valid rows to import");
  }

  const claimed = await Import.updateOne({ _id: upload._id, status: "uploaded" }, { status: "processing" });
  if (!claimed.modifiedCount) throw new ApiError(409, "ALREADY_IMPORTED", "This file is already being imported");
  try {
    await saveRecords(res.locals.auth.orgId, clientId, records);
  } catch (error) {
    await Import.updateOne({ _id: upload._id }, { status: "uploaded" });
    throw error;
  }
  await Import.updateOne(
    { _id: upload._id },
    { status: "done", rowCount, savedDays: records.length, errorCount, $unset: { rawCsv: 1 } },
  );
  res.json({ savedDays: records.length, errorCount });
});
