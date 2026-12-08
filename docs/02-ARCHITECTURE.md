# Architecture and Folder Structure

## 1. System overview

```mermaid
flowchart LR
  B[Browser] --> V[Vercel<br/>React app]
  V -- "/api rewrite" --> A[Render<br/>Express API]
  A --> D[(MongoDB Atlas)]
  A -- creates job --> D
  W[Worker] -- takes job --> D
  W --> C[AI provider: Gemini API]
```

The worker runs inside the API process at first, started from its own entry file so it can be moved to a separate service later without a rewrite.

## 2. Components and why they exist

| Component | Purpose | Engineering concept |
|---|---|---|
| **React app** | Screens and interaction; never calculates business metrics | Separation of concerns |
| **TanStack Query** | Fetches and caches server data, handles loading and errors | Server state differs from UI state |
| **Express API** | Checks identity and input, runs business logic | Layered architecture |
| **Zod schemas** | One definition of data shape, used by client, server and AI output | Validation at boundaries |
| **MongoDB** | Stores everything, including the job queue and sessions | Document modelling, indexing |
| **Metrics engine** | Turns raw rows into KPIs | Pure functions: same input, same output, easy to test |
| **Rules engine** | Flags problems and measures spend at stake | Explainable logic before machine learning |
| **Evidence validator** | Blocks unsupported or invented claims | Never trust model output unchecked |
| **Outcome evaluator** | Compares baseline with review period | Feedback loop |
| **Job worker** | Runs slow work (AI, imports) outside the web request | Asynchronous processing, retries |
| **AI layer** | The only code that talks to an AI vendor | Isolating an external dependency |

## 3. Request layers

```
route       which URL and method
middleware  who are you, may you access this client, is the input valid
controller  translate HTTP to a function call
service     business rules
repository  database queries, always scoped by orgId
```

Why: each layer has one reason to change, services can be tested without HTTP, and tenant filtering lives in one place.

## 4. Folder structure

```
ai-marketing-intelligence/
├─ apps/
│  ├─ web/
│  │  └─ src/
│  │     ├─ app/            routing, providers, layout shell
│  │     ├─ components/ui/  buttons, cards, tables, evidence tag
│  │     ├─ features/       auth, clients, analytics, intelligence,
│  │     │                  advisor, decisions, imports
│  │     ├─ lib/            API client, INR and date formatting
│  │     └─ styles/         design tokens
│  └─ api/
│     ├─ src/
│     │  ├─ server.ts       starts the web server
│     │  ├─ worker.ts       starts job processing
│     │  ├─ config/         validated environment variables
│     │  ├─ middleware/     auth, client access, validation, errors, rate limit
│     │  ├─ modules/        auth, clients, intelligence, sources, imports,
│     │  │                  analytics, advisor, decisions, jobs
│     │  │   └─ <name>/     routes, controller, service, repository, model
│     │  ├─ domain/         pure logic: no database, no HTTP, no AI
│     │  │   ├─ metrics/
│     │  │   ├─ rules/
│     │  │   ├─ evidence/
│     │  │   └─ outcomes/
│     │  └─ ai/             provider interface, vendor adapters, prompts, fallback
│     ├─ evals/             AI quality test cases
│     ├─ scripts/           demo data seeding
│     └─ tests/
├─ packages/
│  └─ shared/               Zod schemas, types, metric keys
├─ docs/
│  └─ decisions/            why we chose things
└─ .github/workflows/       lint, type check, test
```

Modules are organised **by feature**, so one change stays mostly in one folder. `domain/` is separate because it is the most valuable and most testable code.

Tooling: npm workspaces (already installed with Node), Vite, Vitest, Supertest, Playwright, ESLint, Prettier.

## 5. AI design

### Intelligence generation
profile + sources → model → validate shape → save as hypotheses.

### Advisor

```mermaid
flowchart TD
  M[Imported data] --> E[Metrics engine]
  E --> R[Rules find problems<br/>and create Measured evidence]
  R --> P[Prompt: findings, profile,<br/>sources, past outcomes]
  P --> C[Model returns structured advice<br/>citing evidence IDs]
  C --> V{Validator}
  V -- fails --> X[Retry once, then drop]
  V -- passes --> S[Backend adds strength and rank,<br/>freezes evidence, saves]
```

The validator checks: output matches the schema, every cited ID exists, the support rules in the PRD are met, and the text contains no typed figures.

**Evidence strength** (strong, moderate, limited) is computed by the backend from sample size and evidence types. The model's own confidence is not used.

**Ranking** uses spend at stake, then strength, then effort. Effort is an AI estimate and is labelled as one.

### Model settings
- Provider chosen by `AI_PROVIDER`; default model `gemini-3.5-flash-lite` at `low` effort, set by `AI_MODEL` and `AI_EFFORT`.
- Structured output validated with Zod, whatever the vendor promises.
- Finish reason checked before reading output.
- Every request is logged with tokens and counted against a monthly limit.
- Real clients' data is sent only when `AI_CLIENT_DATA=all`.

## 6. Security

| Risk | Control |
|---|---|
| Cross-tenant access | `orgId` comes from the session; one client-access check on every client route; tests |
| Password theft | Slow salted hashing (argon2) |
| Session theft and CSRF | httpOnly, Secure, SameSite cookie; origin check on writes |
| Malicious CSV | Size and row limits; escape formula-like cells on any export |
| Instructions hidden in imported text | Campaign names and sources are passed as data; output is validated |
| AI bill abuse | Rate limits, monthly cap, read-only demo with pre-generated results |

## 7. Scalability and maintainability

Scale only when measurement shows a need.

| Built now | Added later if needed |
|---|---|
| Stateless API (sessions in database) | More API instances |
| Separate worker entry point | Worker as its own service, Redis queue |
| Indexed queries, pagination | Pre-computed daily summaries |
| `orgId` and `role` everywhere | Per-client permissions, audit log |
| One import interface | GA4, Google Ads, Meta connectors |
| API versioned as `/api/v1` | New versions without breaking clients |

## 8. Deployment

Vercel (web, forwarding `/api` to the API so cookies stay same-origin), Render (API), MongoDB Atlas (data). Render's free service sleeps after 15 minutes idle and takes about a minute to wake. "Review due" is worked out when data is read, so the MVP needs no scheduler.
