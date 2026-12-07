/** Shared read helpers for client performance data. Every query is scoped by clientId. */
import type { Id } from "../db/models.ts";
import type { Channel, Range } from "@ami/shared";
import { Campaign, MetricDaily, type ClientDoc } from "../db/models.ts";
import { addDays, previousRange, todayIn } from "../domain/dates.ts";
import type { MetricRow } from "../domain/metrics.ts";
import type { CampaignData } from "../domain/rules.ts";

export type DatedRow = MetricRow & { date: string; campaignId: string };

export async function latestDataDate(clientId: Id, campaignId?: string): Promise<string | null> {
  const row = await MetricDaily.findOne(campaignId ? { clientId, campaignId } : { clientId })
    .sort({ date: -1 })
    .select("date")
    .lean();
  return row?.date ?? null;
}

const MAX_DAYS = 731;

/** Requested dates, defaulting to the 30 days up to the newest data. */
export async function resolveRange(client: ClientDoc, input: { from?: string; to?: string }): Promise<Range> {
  const to = input.to ?? (await latestDataDate(client._id)) ?? todayIn(client.timezone);
  const from = input.from ?? addDays(to, -29);
  const earliest = addDays(to, -(MAX_DAYS - 1));
  return { from: from > to ? to : from < earliest ? earliest : from, to };
}

export async function loadRows(clientId: Id, range: Range, campaignId?: string): Promise<DatedRow[]> {
  const rows = await MetricDaily.find({
    clientId,
    ...(campaignId ? { campaignId } : {}),
    date: { $gte: range.from, $lte: range.to },
  }).lean();
  return rows.map((r) => ({ ...r, campaignId: String(r.campaignId) }) as unknown as DatedRow);
}

/** Campaigns with rows for the period and for the equal-length period before it. */
export async function loadCampaignData(clientId: Id, range: Range) {
  const previous = previousRange(range.from, range.to);
  const [campaigns, rows] = await Promise.all([
    Campaign.find({ clientId }).lean(),
    loadRows(clientId, { from: previous.from, to: range.to }),
  ]);
  const byCampaign = new Map<string, DatedRow[]>();
  for (const row of rows) {
    const list = byCampaign.get(row.campaignId);
    if (list) list.push(row);
    else byCampaign.set(row.campaignId, [row]);
  }
  const data: CampaignData[] = campaigns.map((c) => {
    const own = byCampaign.get(String(c._id)) ?? [];
    return {
      id: String(c._id),
      name: c.name!,
      channel: c.channel as Channel,
      current: own.filter((r) => r.date >= range.from),
      previous: own.filter((r) => r.date < range.from),
    };
  });
  return { campaigns: data, previous };
}
