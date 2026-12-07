# Database Design

## 1. Relationships

```mermaid
erDiagram
  ORGANIZATION ||--o{ MEMBERSHIP : has
  USER ||--o{ MEMBERSHIP : has
  ORGANIZATION ||--o{ CLIENT : manages
  CLIENT ||--o{ CAMPAIGN : runs
  CAMPAIGN ||--o{ METRIC_DAILY : records
  CLIENT ||--o{ IMPORT : receives
  CLIENT ||--o{ SOURCE : holds
  CLIENT ||--o{ PERSONA : has
  CLIENT ||--o{ INTELLIGENCE_REPORT : has
  CLIENT ||--o{ RECOMMENDATION : gets
  RECOMMENDATION ||--o| DECISION : becomes
  CLIENT ||--o{ DECISION : logs
```

The first build omits `personas` and `intelligenceReports`; see [the implementation notes](decisions/0001-mvp-build.md).

## 2. Conventions

- Client-owned documents carry `orgId`, `clientId`, `createdAt`, `updatedAt` (not repeated below).
- Money: integer **paise** (field names end in `Minor`). Floating point cannot hold money exactly.
- Metric dates: `YYYY-MM-DD` text in the client's timezone, so a day never shifts through timezone conversion.
- A missing value is `null`, which means "not tracked". Zero means "tracked, and none".
- **Embed** small data that is read together; use a **separate collection** for data that grows without limit.

## 3. Collections

### Identity

**`users`**: who can log in.
`email` (unique), `passwordHash`, `name`

**`organizations`**: the agency; the boundary for data isolation.
`name`, `aiMonthlyBudgetUsd`

**`memberships`**: connects users to organisations, so teams and roles can be added without restructuring.
`userId`, `orgId`, `role` (owner, member). Unique: `userId + orgId`

**`sessions`**: logged-in sessions, managed by the session library, expiring automatically.

### Client context

**`clients`**: one workspace per agency client.
```
name, status (active, archived), isDemo
currency: "INR", timezone: "Asia/Kolkata", spendIncludesTax: boolean
profile: {
  industry, offer, priceBand, locations[], website,
  goals[], monthlyBudgetMinor, primaryMetric (cpl, cac, roas)
}
```
Index: `orgId + status`

**`sources`**: the library of Sourced information.
`kind` (client_statement, web), `title`, `quote`, `url`, `statedBy`, `statedOn`, `addedBy`

**`personas`**: buyer hypotheses.
`name`, `summary`, `pains[]`, `motivations[]`, `channels[]`, `messages[]`, `basedOnSourceIds[]`, `editedByUser`, `aiRunId`

**`intelligenceReports`**: a dated version of audiences, opportunities and strategy.
`audiences[]`, `opportunities[]`, `strategySummary`, `aiRunId`
Index: `clientId + createdAt`

### Performance data

**`imports`**: audit trail of where numbers came from.
`filename`, `status` (uploaded, processing, done, failed), `mapping`, `dateFormat`, `rawCsv` (removed after processing), `rowCount`, `errors[]` (capped), `createdBy`

**`campaigns`**
`channel` (google_search, google_display, youtube, meta, linkedin, whatsapp, email, other), `name`, `key` (platform ID, or the normalised name), `objective`
Unique: `clientId + channel + key`

**`metricDaily`**: one row per campaign per day; the raw material for every calculation.
`campaignId`, `date`, `impressions`, `clicks`, `spendMinor`, `conversions`, `leads`, `qualifiedLeads`, `customers`, `revenueMinor`, `importId`
Unique: `campaignId + date`. Index: `clientId + date`

CSV rows for the same campaign and day (for example ad-level exports) are added together first. A re-import then **replaces** that day's values, which prevents double counting.

Ratios such as CTR and CAC are **not stored**. They are calculated from totals, so they can't go stale.

### Decision loop

**`recommendations`**
```
kind: optimisation | experiment
title, action, reasoning
scope: { level: client | channel | campaign, channel?, campaignId? }
metricKey, direction: increase | decrease
effort: low | medium | high          (AI estimate)
evidence: [ {                        (frozen copy)
  ref, type: measured | sourced | hypothesis, statement,
  metric?: { key, value, from, to, sample },
  sourceId?, url?, statedOn?
} ]
strength: strong | moderate | limited   (backend)
spendAtStakeMinor, rank                 (backend)
status: new | accepted | dismissed | superseded
dismissReason, runId, aiRunId
```
Index: `clientId + status + rank`

Evidence is embedded because it is small, always read with its recommendation, and must not change afterwards.

**`decisions`**: the decision journal.
```
recommendationId?           (a decision may also be entered by hand)
title, hypothesis, scope, metricKey, direction
targetValue                 (set by the user)
baseline: { value, from, to, sample }     (frozen)
startDate, reviewDate
status: active | reviewed | abandoned
outcome?: {
  value, from, to, sample, change,
  verdict: met | partly_met | not_met | inconclusive,
  confounders[], notes, reviewedBy, reviewedAt
}
```
Index: `clientId + status + reviewDate`

### Operations

**`jobs`**: the queue.
`type`, `payload`, `status` (queued, running, succeeded, failed), `attempts`, `lockedAt`, `error`, `result`
Index: `status + createdAt`. Unique among queued and running jobs: `clientId + type`, so a double click doesn't pay for AI twice.

**`aiRuns`**: cost and quality log.
`task`, `model`, `promptVersion`, `inputTokens`, `outputTokens`, `costUsd`, `latencyMs`, `status`, `rejectionReason`
Index: `orgId + createdAt`

**`personas`**: `generatedBy` (ai, rules, sample), `content` (each point carries its basis and sources). Index: `clientId`.

**`reports`**: `title`, `from`, `to`, `generatedBy`, `data` (a frozen snapshot of figures, commentary and evidence). Index: `clientId + createdAt`.

## 4. Added after the MVP

`competitors`, `snapshots`, `assets`, `leads`, `workflows`, `workflowRuns`, `auditLog`. Their design is settled when each phase starts.

## 5. Calculation rules

| Metric | Formula |
|---|---|
| CTR | clicks / impressions |
| CPC | spend / clicks |
| Conversion rate | conversions / clicks |
| CPL | spend / leads |
| CAC | ad spend / customers |
| ROAS | attributed revenue / ad spend |

1. Add up first, then divide. Averaging daily ratios gives wrong answers.
2. Use only rows where both fields are tracked.
3. A zero denominator gives "n/a".
4. CAC here includes ad spend only, and is labelled so.

## 6. Outcome rules

- Review period: from `startDate` up to the day before `reviewDate`.
- Baseline: a period of equal length just before `startDate`. If `startDate` is later than the newest imported data, the baseline ends at the newest data instead. Its dates are shown and it is frozen when the decision is created.
- **Inconclusive** if data is missing for either period or below the minimum sample.
- **Met** if the target is reached. **Partly met** if the value moved the right way but fell short. Otherwise **not met**.
- Starting minimums (configurable): CTR 1,000 impressions; CPC or conversion rate 100 clicks; CPL 20 leads; CAC or ROAS 10 customers.

These minimums are practical guards, not tests of statistical significance, and a "met" verdict does not prove the decision caused the change.
