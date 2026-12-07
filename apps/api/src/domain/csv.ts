import { parse } from "csv-parse/sync";
import {
  IMPORT_FIELDS,
  type Channel,
  type DateFormat,
  type ImportField,
  type ImportMapping,
} from "@ami/shared";
import type { Field, MetricRow } from "./metrics.ts";

export const MAX_ROWS = 20_000;
const MAX_ERRORS = 50;

const ALIASES: Record<ImportField, string[]> = {
  date: ["date", "day", "reporting starts"],
  campaign: ["campaign", "campaign name"],
  channel: ["channel", "platform", "source"],
  campaignId: ["campaign id"],
  impressions: ["impressions", "impr", "impr."],
  clicks: ["clicks", "link clicks"],
  spend: ["spend", "cost", "amount spent", "amount spent (inr)"],
  conversions: ["conversions", "results"],
  leads: ["leads"],
  qualifiedLeads: ["qualified leads", "mql", "sql"],
  customers: ["customers", "sales", "orders", "purchases"],
  revenue: ["revenue", "conv. value", "purchases conversion value", "revenue (inr)"],
};

const CHANNEL_ALIASES: Record<string, Channel> = {
  "google search": "google_search",
  google: "google_search",
  search: "google_search",
  google_search: "google_search",
  "google display": "google_display",
  display: "google_display",
  google_display: "google_display",
  youtube: "youtube",
  meta: "meta",
  facebook: "meta",
  instagram: "meta",
  linkedin: "linkedin",
  whatsapp: "whatsapp",
  email: "email",
  other: "other",
};

const COLUMN_TO_FIELD: Partial<Record<ImportField, Field>> = {
  impressions: "impressions",
  clicks: "clicks",
  spend: "spendMinor",
  conversions: "conversions",
  leads: "leads",
  qualifiedLeads: "qualifiedLeads",
  customers: "customers",
  revenue: "revenueMinor",
};

export const normalise = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export function readCsv(text: string): { headers: string[]; rows: string[][] } {
  const all = parse(text, {
    bom: true,
    skip_empty_lines: true,
    relax_column_count: true,
    trim: true,
  }) as string[][];
  // Ad platform exports often put a report title above the header row.
  const known = new Set(Object.values(ALIASES).flat());
  const found = all.slice(0, 6).findIndex((r) => r.filter((c) => known.has(normalise(c))).length >= 2);
  const headerIndex = Math.max(found, 0);
  const headers = all[headerIndex] ?? [];
  return { headers, rows: all.slice(headerIndex + 1) };
}

export function suggestMapping(headers: string[]): Partial<Record<ImportField, string>> {
  const mapping: Partial<Record<ImportField, string>> = {};
  for (const field of IMPORT_FIELDS) {
    const match = ALIASES[field]
      .map((alias) => headers.find((h) => normalise(h) === alias))
      .find(Boolean);
    if (match) mapping[field] = match;
  }
  return mapping;
}

export function parseDate(value: string, format: DateFormat): string | null {
  const parts = value.trim().split(format.includes("/") ? "/" : "-");
  const order = format.split(/[-/]/);
  if (parts.length !== 3) return null;
  const pick = (token: string) => parts[order.indexOf(token)] ?? "";
  const [y, m, d] = [pick("YYYY"), pick("MM"), pick("DD")];
  if (!/^\d{4}$/.test(y) || !/^\d{1,2}$/.test(m) || !/^\d{1,2}$/.test(d)) return null;
  const iso = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null;
}

/** Returns null for an empty cell (not tracked), undefined for an invalid one. */
export function parseNumber(value: string): number | null | undefined {
  const cleaned = value.replace(/[₹,\s]|INR|Rs\.?/gi, "");
  if (cleaned === "" || cleaned === "-" || cleaned === "--") return null;
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return undefined;
  return Number(cleaned);
}

export interface ImportRecord {
  channel: Channel;
  key: string;
  /** Platform campaign ID, when the file has one. */
  externalId?: string;
  name: string;
  date: string;
  values: MetricRow;
}

export function buildRecords(text: string, options: ImportMapping) {
  const { headers, rows } = readCsv(text);
  const { mapping, dateFormat, defaultChannel } = options;
  const errors: { row: number; message: string }[] = [];
  let errorCount = 0;
  const fail = (row: number, message: string) => {
    errorCount++;
    if (errors.length < MAX_ERRORS) errors.push({ row, message });
  };

  const column = (field: ImportField) => (mapping[field] ? headers.indexOf(mapping[field]!) : -1);
  const metricFields = (Object.keys(COLUMN_TO_FIELD) as ImportField[]).filter((f) => column(f) >= 0);

  if (column("date") < 0 || column("campaign") < 0) fail(0, "Map both the date and campaign columns");
  else if (!metricFields.length) fail(0, "Map at least one number column");
  else if (rows.length > MAX_ROWS) fail(0, `File has more than ${MAX_ROWS} rows`);
  if (errorCount) return { records: [] as ImportRecord[], errors, errorCount, rowCount: rows.length };

  const records = new Map<string, ImportRecord>();
  rows.forEach((row, index) => {
    const line = index + 2;
    const cell = (field: ImportField) => row[column(field)]?.trim() ?? "";

    const date = parseDate(cell("date"), dateFormat);
    if (!date) return fail(line, `Date "${cell("date").slice(0, 30)}" does not match ${dateFormat}`);
    const name = cell("campaign").slice(0, 200);
    if (!name) return fail(line, "Campaign name is empty");

    let channel = defaultChannel;
    if (column("channel") >= 0 && cell("channel")) {
      const found = CHANNEL_ALIASES[normalise(cell("channel"))];
      if (!found) return fail(line, `Unknown channel "${cell("channel").slice(0, 30)}"`);
      channel = found;
    }

    const values: MetricRow = {};
    for (const field of metricFields) {
      const parsed = parseNumber(cell(field));
      if (parsed === undefined) return fail(line, `"${mapping[field]}" is not a positive number`);
      const target = COLUMN_TO_FIELD[field]!;
      values[target] = parsed === null ? null : target.endsWith("Minor") ? Math.round(parsed * 100) : parsed;
    }

    const id = column("campaignId") >= 0 ? cell("campaignId") : "";
    const key = (id || normalise(name)).slice(0, 200);
    const recordKey = JSON.stringify([channel, key, date]);
    const existing = records.get(recordKey);
    if (!existing) {
      records.set(recordKey, { channel, key, externalId: id.slice(0, 200) || undefined, name, date, values });
      return;
    }
    // Several rows for one campaign and day (for example ad-level exports) are added together.
    for (const [field, value] of Object.entries(values) as [Field, number | null][]) {
      if (value !== null) existing.values[field] = (existing.values[field] ?? 0) + value;
    }
  });

  return { records: [...records.values()], errors, errorCount, rowCount: rows.length };
}
