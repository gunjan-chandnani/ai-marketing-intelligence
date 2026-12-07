# MVP Development Plan

**Pace:** 10 to 12 hours a week. **Length:** 14 weeks, about 140 to 170 hours.
Starting in mid-December 2026 with no breaks, this ends around late March 2027. Treat it as an estimate and recheck after week 3.

## 1. Milestones

| # | Weeks | Build | Done when | Engineering you learn | Marketing you learn |
|---|---|---|---|---|---|
| M0 | 1 | Workspaces, TypeScript, lint, tests, CI, first deploy | A push runs checks; live page calls live API | Monorepo, CI/CD | |
| M1 | 2–3 | Auth, organisations, tenancy middleware, app shell, design tokens | Isolation test passes | Sessions, hashing, authorisation | How agencies organise clients |
| M2 | 4 | Clients, business profile, sources, demo data generator | Demo client has 6 months of data with planted problems | Schema design, seeding | Business profile, channels, seasonality |
| M3 | 5–6 | CSV upload, mapping, preview, commit | Re-import changes no totals | Parsing, validation, idempotency | What ad platform exports contain |
| M4 | 7–8 | Metrics engine, rules, dashboards | Numbers match a hand-made spreadsheet | Aggregation, pure functions, charting | CTR, CPL, CAC, ROAS, funnel, attribution |
| M5 | 9–10 | Job worker, AI layer, cost log, personas and opportunities | Valid, editable output; cost visible | Queues, structured AI output | Segmentation, personas |
| M6 | 11–12 | Advisor, evidence validator, first evaluation set | Finds planted problems; unsupported advice is rejected | Guarding and evaluating AI | Diagnosing funnel problems |
| M7 | 13 | Decision journal and outcome review | Full loop works on demo data | State transitions | Baselines, targets, confounders |
| M8 | 14 | Polish, mobile, accessibility, demo mode, README, video | A stranger completes the journey unaided | Releasing | Explaining value to a client |

Deployment happens in M0, so problems appear early.

## 2. First week in detail

1. Create the workspaces: `apps/web`, `apps/api`, `packages/shared`.
2. TypeScript strict mode, ESLint, Prettier.
3. `GET /api/v1/health` and a page that displays it.
4. One shared Zod schema used by both sides.
5. One test and a CI workflow.
6. Deploy to Vercel and Render.

You will need free GitHub, Vercel, Render and MongoDB Atlas accounts. A Claude Console account with a small spending limit is needed by week 9.

## 3. How each task runs

1. I explain the concept and the marketing reason.
2. You decide any real trade-off.
3. We build a small slice: database, API, screen, test.
4. You make one change yourself or explain it back.
5. We commit, and record notable choices in `docs/decisions/`.

You write the metrics engine, tenancy check and outcome evaluator, with my review. These are what interviewers are likely to ask about.

## 4. If time runs short

Cut in this order, keeping the decision loop intact:

1. Dark theme.
2. Intelligence report (keep personas).
3. Funnel chart polish and period presets.
4. Manual web sources (keep client statements).

Never cut: tenancy isolation, metric tests, evidence validation, decision journal.

## 5. Definition of done

- Type check, lint and tests pass.
- Loading, empty and error states exist.
- Works on a phone-width screen.
- New data routes have an isolation test.
- No secrets committed.
