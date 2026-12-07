# AI Marketing Intelligence Platform

A marketing decision system for small agencies: **Evidence → Recommendation → Decision → Outcome**.

- Every number is calculated by backend code. The AI explains and suggests; it never calculates.
- Every recommendation is tagged **Measured**, **Sourced** or **Hypothesis**, and unsupported advice is rejected.
- Accepted advice goes into a decision journal with a target and review date, then gets a verdict.

## Run it

Needs Node 22+ and a MongoDB server on `127.0.0.1:27017`.

```bash
npm install
cp .env.example .env      # then set SESSION_SECRET
npm run dev
```

Open http://localhost:5173. Choose **Explore the demo**, or create an account and **Load sample client**.
Sample data is synthetic.

### Turning on Claude

Add `ANTHROPIC_API_KEY=...` to `.env` (a key from the Claude Console, with a spending limit) and restart.
Without it, advice comes from fixed rules and is labelled that way. `AI_MONTHLY_BUDGET_USD` caps spend per organisation.

## Check it

```bash
npm run check   # types, lint, tests, build
```

Tests create a temporary database named `ami_test_*` and drop it afterwards.

## Layout

| Folder | Contents |
|---|---|
| `apps/web` | React, Tailwind, Recharts |
| `apps/api/src/domain` | Metrics, rules, evidence checks, outcomes, CSV parsing (pure functions) |
| `apps/api/src/modules` | HTTP routes and application logic |
| `apps/api/src/ai` | Claude integration and the rule-based advisor |
| `packages/shared` | Types and validation used by both sides |

## Deploy

1. **MongoDB Atlas:** create a cluster and copy its connection string.
2. **Render:** create a Blueprint from `render.yaml` and fill in `MONGODB_URI` and `APP_ORIGIN` (your Vercel URL).
3. **Vercel:** set the Render URL in `vercel.json`, then import the repository.

## Documents

[Requirements](docs/01-PRD.md) · [Architecture](docs/02-ARCHITECTURE.md) · [Database](docs/03-DATABASE.md) ·
[API](docs/04-API.md) · [Plan](docs/05-MVP-PLAN.md) · [Build notes](docs/decisions/0001-mvp-build.md)
