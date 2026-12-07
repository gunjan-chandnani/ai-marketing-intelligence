export const CHANNELS = [
  "google_search",
  "google_display",
  "youtube",
  "meta",
  "linkedin",
  "whatsapp",
  "email",
  "other",
] as const;
export type Channel = (typeof CHANNELS)[number];

export const CHANNEL_LABELS: Record<Channel, string> = {
  google_search: "Google Search",
  google_display: "Google Display",
  youtube: "YouTube",
  meta: "Meta",
  linkedin: "LinkedIn",
  whatsapp: "WhatsApp",
  email: "Email",
  other: "Other",
};

export const METRIC_KEYS = [
  "spend",
  "impressions",
  "clicks",
  "conversions",
  "leads",
  "qualifiedLeads",
  "customers",
  "revenue",
  "ctr",
  "cpc",
  "cvr",
  "cpl",
  "cac",
  "roas",
] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];

export type MetricUnit = "paise" | "count" | "ratio" | "multiple";

export const METRICS: Record<
  MetricKey,
  { label: string; unit: MetricUnit; better: "up" | "down" | "neutral"; help: string }
> = {
  spend: { label: "Ad spend", unit: "paise", better: "neutral", help: "Money spent on ads" },
  impressions: { label: "Impressions", unit: "count", better: "up", help: "Times ads were shown" },
  clicks: { label: "Clicks", unit: "count", better: "up", help: "Clicks on ads" },
  conversions: { label: "Conversions", unit: "count", better: "up", help: "Platform-reported conversions" },
  leads: { label: "Leads", unit: "count", better: "up", help: "People who showed interest" },
  qualifiedLeads: { label: "Qualified leads", unit: "count", better: "up", help: "Leads worth pursuing" },
  customers: { label: "Customers", unit: "count", better: "up", help: "People who paid" },
  revenue: { label: "Attributed revenue", unit: "paise", better: "up", help: "Revenue the platforms credit to ads" },
  ctr: { label: "CTR", unit: "ratio", better: "up", help: "Clicks ÷ impressions" },
  cpc: { label: "CPC", unit: "paise", better: "down", help: "Spend ÷ clicks" },
  cvr: { label: "Conversion rate", unit: "ratio", better: "up", help: "Conversions ÷ clicks" },
  cpl: { label: "Cost per lead", unit: "paise", better: "down", help: "Spend ÷ leads" },
  cac: { label: "Acquisition cost", unit: "paise", better: "down", help: "Ad spend ÷ customers (ad spend only)" },
  roas: { label: "ROAS", unit: "multiple", better: "up", help: "Attributed revenue ÷ ad spend (not profit)" },
};

const inr0 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const inr2 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
const count = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });

export function formatInr(paise: number): string {
  const rupees = paise / 100;
  return Math.abs(rupees) < 100 ? inr2.format(rupees) : inr0.format(rupees);
}

export function formatMetric(key: MetricKey, value: number | null): string {
  if (value === null) return "n/a";
  switch (METRICS[key].unit) {
    case "paise":
      return formatInr(value);
    case "ratio":
      return `${(value * 100).toFixed(2)}%`;
    case "multiple":
      return `${value.toFixed(2)}×`;
    default:
      return count.format(value);
  }
}

export function formatDate(isoDate: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${isoDate}T00:00:00Z`));
}
