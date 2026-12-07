import { model, Schema, type InferSchemaType, type Types } from "mongoose";

const id = { type: Schema.Types.ObjectId, required: true } as const;
const text = { type: String, default: "" } as const;
const num = { type: Number, default: null } as const;
const options = { timestamps: true, minimize: false } as const;
/** Fields every client-owned document carries, so tenancy can always be filtered. */
const tenant = { orgId: id, clientId: id };

const userSchema = new Schema(
  { email: { type: String, required: true, unique: true }, passwordHash: String, name: String },
  options,
);

const organizationSchema = new Schema(
  { name: { type: String, required: true }, isDemo: { type: Boolean, default: false } },
  options,
);

const membershipSchema = new Schema(
  { userId: id, orgId: id, role: { type: String, enum: ["owner", "member"], default: "owner" } },
  options,
);
membershipSchema.index({ userId: 1, orgId: 1 }, { unique: true });

const clientSchema = new Schema(
  {
    orgId: id,
    name: { type: String, required: true },
    status: { type: String, enum: ["active", "archived"], default: "active" },
    isDemo: { type: Boolean, default: false },
    currency: { type: String, default: "INR" },
    timezone: { type: String, default: "Asia/Kolkata" },
    spendIncludesTax: { type: Boolean, default: false },
    profile: {
      industry: text,
      offer: text,
      locations: text,
      website: text,
      goals: text,
      monthlyBudgetMinor: num,
      primaryMetric: { type: String, default: "cpl" },
    },
  },
  options,
);
clientSchema.index({ orgId: 1, status: 1 });

const sourceSchema = new Schema(
  { ...tenant, kind: String, title: String, quote: String, url: String, statedBy: text, statedOn: String },
  options,
);
sourceSchema.index({ clientId: 1 });

const importSchema = new Schema(
  {
    ...tenant,
    filename: String,
    status: { type: String, enum: ["uploaded", "processing", "done"], default: "uploaded" },
    rawCsv: String,
    rowCount: Number,
    savedDays: Number,
    errorCount: Number,
  },
  options,
);
importSchema.index({ clientId: 1, createdAt: -1 });

const campaignSchema = new Schema(
  { ...tenant, channel: String, name: String, key: String, nameKey: String, externalId: String },
  options,
);
campaignSchema.index({ clientId: 1, channel: 1, key: 1 }, { unique: true });

const metricDailySchema = new Schema({
  ...tenant,
  campaignId: id,
  date: { type: String, required: true },
  impressions: num,
  clicks: num,
  spendMinor: num,
  conversions: num,
  leads: num,
  qualifiedLeads: num,
  customers: num,
  revenueMinor: num,
});
metricDailySchema.index({ campaignId: 1, date: 1 }, { unique: true });
metricDailySchema.index({ clientId: 1, date: 1 });

const recommendationSchema = new Schema(
  {
    ...tenant,
    runId: id,
    rank: Number,
    kind: String,
    title: String,
    action: String,
    steps: [String],
    rule: String,
    reasoning: String,
    effort: String,
    scope: Schema.Types.Mixed,
    metricKey: String,
    direction: String,
    strength: String,
    spendAtStakeMinor: Number,
    // A frozen copy: later imports must not change why advice was given.
    evidence: [Schema.Types.Mixed],
    status: { type: String, enum: ["new", "accepted", "dismissed", "superseded"], default: "new" },
    generatedBy: String,
    dismissReason: String,
  },
  options,
);
recommendationSchema.index({ clientId: 1, status: 1, rank: 1 });

const decisionSchema = new Schema(
  {
    ...tenant,
    recommendationId: Schema.Types.ObjectId,
    title: String,
    hypothesis: String,
    scope: Schema.Types.Mixed,
    metricKey: String,
    direction: String,
    targetValue: Number,
    baseline: Schema.Types.Mixed,
    startDate: String,
    reviewDate: String,
    status: { type: String, enum: ["active", "reviewed", "abandoned"], default: "active" },
    outcome: Schema.Types.Mixed,
  },
  options,
);
decisionSchema.index({ clientId: 1, status: 1, reviewDate: 1 });

const personaSchema = new Schema({ ...tenant, generatedBy: String, content: Schema.Types.Mixed }, options);
personaSchema.index({ clientId: 1 });

// `data` is a frozen snapshot, so a report never changes after it has been shared.
const reportSchema = new Schema(
  { ...tenant, title: String, from: String, to: String, generatedBy: String, data: Schema.Types.Mixed },
  options,
);
reportSchema.index({ clientId: 1, createdAt: -1 });

const jobSchema = new Schema(
  {
    ...tenant,
    type: { type: String, required: true },
    payload: Schema.Types.Mixed,
    status: { type: String, enum: ["queued", "running", "succeeded", "failed"], default: "queued" },
    /** True while queued or running. */
    active: { type: Boolean, default: true },
    lockedAt: Date,
    error: String,
    result: Schema.Types.Mixed,
  },
  options,
);
jobSchema.index({ status: 1, createdAt: 1 });
// One unfinished job of a type per client, so a double click can't pay for AI twice.
jobSchema.index({ clientId: 1, type: 1 }, { unique: true, partialFilterExpression: { active: true } });

const aiRunSchema = new Schema(
  {
    ...tenant,
    task: String,
    model: String,
    promptVersion: String,
    inputTokens: Number,
    outputTokens: Number,
    costUsd: Number,
    latencyMs: Number,
    status: String,
    detail: String,
  },
  options,
);
aiRunSchema.index({ orgId: 1, createdAt: -1 });

export const User = model("User", userSchema);
export const Organization = model("Organization", organizationSchema);
export const Membership = model("Membership", membershipSchema);
export const Client = model("Client", clientSchema);
export const Source = model("Source", sourceSchema);
export const Import = model("Import", importSchema);
export const Campaign = model("Campaign", campaignSchema);
export const MetricDaily = model("MetricDaily", metricDailySchema, "metricDaily");
export const Recommendation = model("Recommendation", recommendationSchema);
export const Decision = model("Decision", decisionSchema);
export const Job = model("Job", jobSchema);
export const Persona = model("Persona", personaSchema);
export const Report = model("Report", reportSchema);
export const AiRun = model("AiRun", aiRunSchema);

/** An ObjectId, or its string form from a session. */
export type Id = Types.ObjectId | string;
export type ClientDoc = InferSchemaType<typeof clientSchema> & { _id: Types.ObjectId };
export const allModels = [
  User, Organization, Membership, Client, Source, Import, Campaign, MetricDaily,
  Recommendation, Decision, Job, AiRun, Persona, Report,
];
