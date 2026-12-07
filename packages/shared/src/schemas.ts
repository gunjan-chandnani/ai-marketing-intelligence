import { z } from "zod";
import { CHANNELS, METRIC_KEYS } from "./metrics.ts";

export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, "Not a real date");

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  organizationName: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(10, "Use at least 10 characters").max(128),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(1).max(128),
});

export const PRIMARY_METRICS = ["cpl", "cac", "roas"] as const;
export type PrimaryMetric = (typeof PRIMARY_METRICS)[number];

export const clientSchema = z.object({
  name: z.string().trim().min(2).max(80),
  spendIncludesTax: z.boolean().default(false),
  profile: z.object({
    industry: z.string().trim().max(80).default(""),
    offer: z.string().trim().max(500).default(""),
    locations: z.string().trim().max(200).default(""),
    website: z.string().trim().max(200).default(""),
    goals: z.string().trim().max(500).default(""),
    monthlyBudgetMinor: z.number().int().min(0).nullable().default(null),
    primaryMetric: z.enum(PRIMARY_METRICS).default("cpl"),
  }),
});
export type ClientInput = z.infer<typeof clientSchema>;

export const sourceSchema = z
  .object({
    kind: z.enum(["client_statement", "web"]),
    title: z.string().trim().min(2).max(120),
    quote: z.string().trim().min(2).max(1000),
    url: z.url({ protocol: /^https?$/ }).max(500).optional(),
    statedBy: z.string().trim().max(120).default(""),
    statedOn: isoDate,
  })
  .refine((s) => s.kind !== "web" || Boolean(s.url), { path: ["url"], message: "A web source needs a link" });

export const DATE_FORMATS = ["YYYY-MM-DD", "DD/MM/YYYY", "DD-MM-YYYY", "MM/DD/YYYY"] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];

export const IMPORT_FIELDS = [
  "date",
  "campaign",
  "channel",
  "campaignId",
  "impressions",
  "clicks",
  "spend",
  "conversions",
  "leads",
  "qualifiedLeads",
  "customers",
  "revenue",
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

export const MAX_CSV_BYTES = 2 * 1024 * 1024;

export const importUploadSchema = z.object({
  filename: z.string().trim().min(1).max(200),
  csv: z.string().min(1).max(MAX_CSV_BYTES, "File is larger than 2 MB"),
});

export const importMappingSchema = z.object({
  mapping: z.partialRecord(z.enum(IMPORT_FIELDS), z.string().max(200)),
  dateFormat: z.enum(DATE_FORMATS),
  defaultChannel: z.enum(CHANNELS).default("other"),
});
export type ImportMapping = z.infer<typeof importMappingSchema>;

export const rangeSchema = z
  .object({ from: isoDate.optional(), to: isoDate.optional() })
  .refine((r) => !r.from || !r.to || r.from <= r.to, { message: "Start date is after end date" });

export const acceptSchema = z.object({
  scopeLevel: z.enum(["campaign", "client"]),
  targetValue: z.number().min(0),
  startDate: isoDate,
  reviewDate: isoDate,
});
export type AcceptInput = z.infer<typeof acceptSchema>;

export const dismissSchema = z.object({ reason: z.string().trim().min(3).max(300) });

export const manualDecisionSchema = z.object({
  title: z.string().trim().min(3).max(160),
  hypothesis: z.string().trim().min(3).max(600),
  metricKey: z.enum(METRIC_KEYS),
  direction: z.enum(["increase", "decrease"]),
  targetValue: z.number().min(0),
  startDate: isoDate,
  reviewDate: isoDate,
});

export const CONFOUNDERS = [
  "Festive season or sale",
  "Price or offer change",
  "Competitor activity",
  "Website or tracking change",
  "Budget changed elsewhere",
  "Other",
] as const;

export const reviewSchema = z.object({
  confounders: z.array(z.enum(CONFOUNDERS)).default([]),
  notes: z.string().trim().max(1000).default(""),
});
