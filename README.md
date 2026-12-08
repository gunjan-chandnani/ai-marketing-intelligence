# AI Marketing Intelligence Platform

A marketing decision system for small digital agencies in India:
**Evidence → Recommendation → Decision → Outcome**.

Most AI marketing tools will happily invent a number. This one can't. Backend code calculates every figure,
the AI only explains and suggests, and anything it says without real evidence is thrown away before it is saved.

![Overview dashboard](docs/images/overview.png)

*Screenshots show synthetic sample data in rule-based mode (AI off).*

## What it does

| Area | Features |
|---|---|
| **Agency portfolio** | All clients with spend, main success metric, change, and what needs attention |
| **Data** | CSV import with column mapping, date formats, preview totals, and no double counting on re-import |
| **Analytics** | Spend, CTR, CPC, conversion rate, cost per lead, acquisition cost, ROAS; trends against the previous period; channel budget share against result share; funnel; budget pacing |
| **Growth advisor** | Rules detect problems and opportunities; AI turns them into specific actions with steps, using the business profile, client statements and past decisions |
| **Customer personas** | Characteristics, pain points, interests, buying motivations, channels and message angles, with each point marked as sourced or assumed |
| **Intelligence reports** | Frozen snapshot with KPIs, charts, channel and campaign analysis, opportunities and next steps; PDF export |
| **Decision journal** | Accept advice with a target and review date; the backend measures the outcome |
| **Access** | Accounts, per-agency data isolation, a read-only demo, light and dark themes, phone to desktop layouts |

| Growth advisor | Customer personas |
|---|---|
| ![Advisor](docs/images/advisor.png) | ![Personas](docs/images/personas.png) |

## How the AI is kept honest

Every statement is labelled **Measured** (calculated from imported data), **Sourced** (said by a named person
or written in the profile) or **Hypothesis** (not yet verified).

1. The backend builds an *evidence pack*: each figure and statement gets an ID.
2. The model receives the pack and must answer in a fixed JSON shape that has no numeric fields.
3. The backend checks the answer. It rejects citations that don't exist, advice without evidence, and text
   that states a quantity, including in words such as "double" or "two lakh".
4. Strength of evidence, money at stake, metric and scope are filled in by code, not by the model.
5. If everything is rejected it retries once, telling the model why.

For personas, the model cannot declare a claim to be sourced: it is sourced only if it cites a statement
that exists. Nothing about *who customers are* is ever labelled measured, because ad data doesn't say that.

Requests are capped per agency per month and logged with tokens, prompt version and rejections.

**Limit:** the checks prove a citation exists, not that it truly supports the sentence. Read before sending to a client.

## Run it

Needs Node 22+ and a MongoDB server on `127.0.0.1:27017`.

```bash
npm install
cp .env.example .env      # then set SESSION_SECRET to a long random string
npm run dev
```

Open http://localhost:5173. Choose **Explore the demo**, or create an account and **Load sample client**.

### Turn on AI (Google Gemini, free tier)

1. Open [Google AI Studio](https://aistudio.google.com/apikey) and create an API key in a project that has
   **no billing account**. The free tier applies only then; linking billing makes every request paid.
2. Add `GEMINI_API_KEY=...` to `.env`. Never commit this file or paste the key anywhere else.
3. Check it: `npm run ai:smoke` sends the synthetic sample client through all three AI features.
4. Restart `npm run dev`. The header shows **Gemini · sample data only**. Load a sample client and try it.

Without a key the product still works: text comes from fixed rules and is labelled **Rule-based**.

| Setting | Default | Purpose |
|---|---|---|
| `AI_PROVIDER` | `gemini` | `gemini`, or `none` to turn AI off |
| `AI_MODEL` | `gemini-3.5-flash-lite` | Model used for all three features |
| `AI_EFFORT` | `low` | How hard the model thinks: `low`, `medium`, `high` |
| `AI_CLIENT_DATA` | `sample` | Whose data may be sent: `sample` clients only, or `all` |
| `AI_MONTHLY_REQUEST_LIMIT` | `200` | Monthly requests per agency |

### Before sending real client data

Google's [Gemini API terms](https://ai.google.dev/gemini-api/terms) for unpaid use (checked December 2026) say
that what you send and receive is used to improve Google's products, that human reviewers may read it, and:
"Do not submit sensitive, confidential, or personal information to the Unpaid Services." Client campaign data
is confidential, so by default only sample clients reach Gemini; every other client gets rule-based text.

Set `AI_CLIENT_DATA=all` only if your key is on a paid tier, or the data is something you are free to share.
Don't import real data into a sample client. The terms also require paid services for apps offered to users in
the EEA, UK or Switzerland.

Free-tier request limits vary by model and are shown in
[AI Studio](https://aistudio.google.com/rate-limit). Other models, such as `gemini-3.8-flash`, can be
selected with `AI_MODEL`.

### Use a different AI provider

All vendor code is behind one interface (`apps/api/src/ai/types.ts`). Add a file in `ai/providers/` that
returns a `Provider`, register it in `ai/index.ts`, and add its name to `AI_PROVIDER` in `config.ts`.
Prompts, evidence checks, logging and the interface need no changes.

### Try it with your own data

Export a daily campaign report as CSV (date, campaign, spend, and whatever else you track), then use
**Data import**. Add the business's offer, locations and customer comments under **Profile & sources**:
they make the advice and personas specific.

## Test it

```bash
npm run check   # types, lint, API and domain tests, production build
npm run e2e     # full browser run (needs Chrome; set E2E_BROWSER=msedge for Edge)
```

Both use temporary databases named `ami_test_*` and drop them afterwards. They cover:

- sign-in, sessions, and one agency being unable to reach another's data
- CSV imports, including re-imports, renamed campaigns and ambiguous names
- analytics values checked against hand calculations
- AI success, rejection, retry, refusal, cut-off answers, API errors, rate-limit retries, the request limit and the real-data guard
- the main user journeys, PDF download, and layouts at phone and tablet widths

The AI tests run the real Gemini adapter against simulated network responses, so they cost nothing. They prove
the handling, not the quality of the writing; `npm run ai:smoke` is how to judge that.

## Stack

TypeScript · React · Tailwind · Recharts · Node · Express · MongoDB · Gemini API · PDFKit

| Folder | Contents |
|---|---|
| `apps/web` | React interface |
| `apps/api/src/domain` | Metrics, rules, evidence checks, outcomes, CSV parsing (pure functions) |
| `apps/api/src/modules` | HTTP routes and application logic |
| `apps/api/src/ai` | Provider interface, Gemini adapter, prompts and the rule-based fallback |
| `packages/shared` | Types and validation used by both sides |

## Deploy

Configuration is included; the app has not been deployed yet.

1. **MongoDB Atlas:** create a cluster near Singapore, a database user, and copy the connection string (include a database name).
2. **Render:** create a Blueprint from `render.yaml`. Enter `MONGODB_URI` and `APP_ORIGIN` (use any `https://` placeholder until
   step 4). Allow Render's outbound IP ranges in Atlas.
3. **Vercel:** in `vercel.json`, replace `YOUR-RENDER-SERVICE` with the name in your Render address, commit and push. Then import
   the repository, keeping the repository root as the Root Directory.
4. **Render:** set `APP_ORIGIN` to the exact Vercel address, with no trailing slash.

**Until step 3 is done, the deployed site cannot reach its API:** the address in `vercel.json` is a placeholder.

AI is off on the deployed site (`AI_PROVIDER: none` in `render.yaml`), so text is rule-based and no Gemini key is needed.
Anyone can register, and visitors would share your Gemini quota, so restrict access before turning it on.

## Not built yet

Direct ad-platform connections, competitor intelligence, campaign content creation, workflow automation,
team invitations and password reset.

## Documents

[Requirements](docs/01-PRD.md) · [Architecture](docs/02-ARCHITECTURE.md) · [Database](docs/03-DATABASE.md) ·
[API](docs/04-API.md) · [Plan](docs/05-MVP-PLAN.md) · [MVP build notes](docs/decisions/0001-mvp-build.md) ·
[AI and reporting notes](docs/decisions/0002-ai-personas-reports.md) ·
[Move to Gemini](docs/decisions/0003-gemini-provider.md)
