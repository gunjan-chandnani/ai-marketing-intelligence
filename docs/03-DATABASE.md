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
  CLIENT ||--o{ REPORT : has
  CLIENT ||--o{ RECOMMENDATION : gets
  CLIENT ||--o{ DECISION : logs
  RECOMMENDATION |o--o| DECISION : becomes
  CLIENT ||--o{ JOB : queues
  JOB |o--o{ RECOMMENDATION : produces
  CLIENT ||--o{ AI_RUN : logs
```

The lines are references by ID; MongoDB does not enforce them. Every collection that belongs to a client also stores `orgId`. A decision entered by hand has no recommendation. A sample client's recommendations carry a `runId` that matches no job.

`personas` and `reports` were added after the first build; see [the AI and reporting notes](decisions/0002-ai-personas-reports.md).

## 2. Conventions

- Client-owned documents carry `orgId` and `clientId`. Every collection except `metricDaily` and `sessions` has `createdAt` and `updatedAt`. None of these are repeated below.
- Allowed values are enforced by the schema for `status` on `clients`, `imports`, `recommendations`, `decisions` and `jobs`, and for `memberships.role`. Other value lists below are kept by the application code.
- Money: integer **paise** (field names end in `Minor`). Floating point cannot hold money exactly.
- Metric dates: `YYYY-MM-DD` text in the client's timezone, so a day never shifts through timezone conversion.
- A missing value is `null`, which means "not tracked". Zero means "tracked, and none".
- **Embed** small data that is read together; use a **separate collection** for data that grows without limit.

## 3. Collections

### Identity

**`users`**: who can log in.
`email` (unique), `passwordHash`, `name`

**`organizations`**: the agency; the boundary for data isolation.
`name`, `isDemo`

**`memberships`**: connects users to organisations, so teams and roles can be added without restructuring.
`userId`, `orgId`, `role` (owner, member). Unique: `userId + orgId`

**`sessions`**: logged-in sessions, managed by the session library, expiring automatically.

### Client context

**`clients`**: one workspace per agency client.
```
name: string (required)
status: active | archived             (default active)
isDemo: boolean                       (default false)
currency: string                      (default "INR")
timezone: string                      (default "Asia/Kolkata")
spendIncludesTax: boolean             (default false)
profile: {
  industry, offer, locations, website, goals: string   (free text, default "")
  monthlyBudgetMinor: number | null                    (default null)
  primaryMetric: cpl | cac | roas                      (default cpl)
}
```
Index: `orgId + status`

**`sources`**: the library of Sourced information.
`kind` (client_statement, web), `title`, `quote`, `url` (required for web), `statedBy` (default empty), `statedOn` (`YYYY-MM-DD` text)
Index: `clientId`

**`personas`**: `generatedBy` (ai, rules, sample), `content` (each point carries its basis and sources). Index: `clientId`.

**`reports`**: `title`, `from`, `to`, `generatedBy`, `data` (a frozen snapshot of figures, commentary and evidence). Index: `clientId + createdAt`.

### Performance data

**`imports`**: history of uploaded CSV files.
`filename`, `status` (uploaded, processing, done), `rawCsv` (removed once done), `rowCount`, `savedDays` (campaign-days saved), `errorCount` (rows rejected)
Index: `clientId + createdAt`

The three counts are set when the import finishes. If saving fails, the status returns to `uploaded`; there is no failed status. A new upload removes the client's earlier uploads still at `uploaded`. The column mapping, date format and row errors are not stored. Sample data is loaded without an import record.

**`campaigns`**
`channel` (google_search, google_display, youtube, meta, linkedin, whatsapp, email, other), `name`, `nameKey` (the name trimmed, lower-cased, with single spaces), `externalId` (platform campaign ID, if a file supplied one), `key` (`externalId`, otherwise `nameKey`)
Unique: `clientId + channel + key`

**`metricDaily`**: one row per campaign per day; the raw material for every calculation.
`campaignId`, `date` (`YYYY-MM-DD` text), and these numbers, each `null` by default: `impressions`, `clicks`, `spendMinor`, `conversions`, `leads`, `qualifiedLeads`, `customers`, `revenueMinor`
Rows do not record which import they came from.
Unique: `campaignId + date`. Index: `clientId + date`

CSV rows for the same campaign and day (for example ad-level exports) are added together first. A re-import then **replaces** that day's values for the mapped columns, which prevents double counting. Unmapped columns keep their values.

Ratios such as CTR and CAC are **not stored**. They are calculated from totals, so they can't go stale.

### Decision loop

**`recommendations`**
```
runId                                (the advisor job that created it)
rank: number                         (backend; order within a run, from 0)
kind: optimisation | experiment
title, action, reasoning: string
steps: string[]                      (up to 6)
rule?: no_result | high_cost | worsening | low_conversion | low_ctr | opportunity
                                     (the finding it addresses, if any)
scope: { level: client | campaign, campaignId?, campaignName?, channel? }
metricKey, direction: increase | decrease
effort: low | medium | high          (estimate by the AI or the fixed rules)
evidence: [ {                        (frozen copy)
  ref, type: measured | sourced | hypothesis, statement,
  metric?: { key, value, from, to, sample },
  url?, statedBy?, statedOn?
} ]
strength: strong | moderate | limited   (backend)
spendAtStakeMinor: number               (backend)
status: new | accepted | dismissed | superseded   (default new)
generatedBy: ai | rules
dismissReason?: string
```
Index: `clientId + status + rank`

Evidence is embedded because it is small, always read with its recommendation, and must not change afterwards.

**`decisions`**: the decision journal.
```
recommendationId?           (a decision may also be entered by hand)
title, hypothesis, scope, metricKey, direction      (scope as above)
targetValue                 (set by the user)
baseline: { value, from, to, sample }     (frozen)
startDate, reviewDate
status: active | reviewed | abandoned
outcome?: {
  value, from, to, sample, changePct,
  verdict: met | partly_met | not_met | inconclusive,
  inconclusiveReason?, confounders[], notes, reviewedAt
}
```
Index: `clientId + status + reviewDate`

### Operations

**`jobs`**: the queue.
`type` (advisor, personas, report), `payload`, `status` (queued, running, succeeded, failed), `active` (true while queued or running), `lockedAt`, `error`, `result`
Index: `status + createdAt`. Unique among queued and running jobs: `clientId + type`, so a double click doesn't pay for AI twice.

**`aiRuns`** (stored as `airuns`): request and quality log.
`task`, `promptVersion`, `model`, `inputTokens`, `outputTokens`, `latencyMs`, `status` (ok, partly_rejected, failed), `detail` (rejection reasons or the error message, up to 500 characters)
Index: `orgId + createdAt`
`model`, token counts and `latencyMs` are absent when a failed request returned no usage figures.

This log also enforces the **monthly request limit**; no separate counter is stored.

- `AI_MONTHLY_REQUEST_LIMIT` (default 200) applies to each organisation. It is one setting for all of them.
- Usage is the number of the organisation's records created since 00:00 UTC on the first of the current month.
- It is checked before each request. At the limit, nothing is sent, nothing is logged and the job fails with "This month's AI request limit has been reached".
- Failed requests count. So does the second request made when the evidence checks reject a whole answer.
- The provider's own HTTP retries after a rate limit or server error do not count separately, so the vendor may receive more requests than are counted here.
- Rule-based runs are not logged and do not count.
- The check does not reserve a place, so several workers running at once could pass the limit slightly. One worker runs jobs one at a time.
- It limits requests, not money.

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
- A review is refused until imported data reaches the end of the review period.
- **Inconclusive** if either period has data for less than 90% of its days, the metric can't be calculated, or it is below the minimum sample.
- **Met** if the target is reached. **Partly met** if the value moved the right way but fell short. Otherwise **not met**.
- Minimums (fixed in code): CTR 1,000 impressions; CPC or conversion rate 100 clicks; CPL 20 leads; CAC or ROAS 10 customers; totals such as spend or leads, 7 tracked campaign-day rows.

These minimums are practical guards, not tests of statistical significance, and a "met" verdict does not prove the decision caused the change.
