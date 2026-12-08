# API Design

Base path: `/api/v1`. JSON in and out. A CSV is sent as text inside JSON.

## 1. Conventions

| Topic | Rule | Why |
|---|---|---|
| Identity | Session cookie | The browser sends it; scripts can't read it |
| Tenancy | Client routes are `/clients/:clientId/...` | One permission check covers them all |
| Not yours | `404`, not `403` | Don't reveal that a record exists |
| Validation | Zod on params, query and body | Reject bad input early |
| Lists | Capped at the newest items | Cursor paging can be added when needed |
| Dates | `?from=YYYY-MM-DD&to=YYYY-MM-DD` | Same meaning everywhere |
| Money | Integer paise; the UI formats it | No rounding drift |
| Slow work | `202 { jobId }`, then poll the job | Web requests stay short |
| Caching | `Cache-Control: no-store` on every response except `/health` | Responses are private to a session |

Error shape:
```json
{ "error": { "code": "VALIDATION_FAILED", "message": "Check the date range", "details": [] } }
```

A metric response keeps "unknown" distinct from zero, and carries what is needed to explain it:
```json
{ "key": "cpl", "value": 41200, "unit": "paise", "sample": 86,
  "previous": 36800, "changePct": 11.96, "from": "2026-11-01", "to": "2026-11-30" }
```
When a value can't be calculated: `"value": null, "reason": "NO_LEADS_TRACKED"`.

## 2. Endpoints

`C` below means `/clients/:clientId`.

### Auth
| Method and path | Purpose |
|---|---|
| `POST /auth/register` | Create user and organisation |
| `POST /auth/login` | Start session |
| `POST /auth/logout` | End session |
| `GET /auth/me` | Current user and organisation |
| `POST /auth/demo` | Start a read-only demo session |

### Clients
| Method and path | Purpose |
|---|---|
| `GET /clients` | Agency home, with attention counts |
| `POST /clients` | Create workspace |
| `GET C` | Details and profile |
| `PATCH C` | Edit |
| `POST C/archive` | Hide the client, keeping its data |
| `POST /clients/sample` | Create a client filled with sample data |

### Sources
| Method and path | Purpose |
|---|---|
| `GET C/sources`, `POST C/sources`, `DELETE C/sources/:id` | Manage Sourced information |

Deleting a source does not alter the frozen copy inside past recommendations.

### Imports
| Method and path | Purpose |
|---|---|
| `POST C/imports` | Upload CSV (up to 2 MB); returns columns, sample rows and suggested mapping |
| `POST C/imports/:id/preview` | Apply mapping and date format; return errors and totals, saving no metrics |
| `POST C/imports/:id/commit` | Save the data |
| `GET C/imports` | History |

The preview step lets a user check totals against the ad platform before anything is saved.

### Analytics
| Method and path | Purpose |
|---|---|
| `GET C/analytics/summary` | KPI cards with previous-period comparison |
| `GET C/analytics/trend?metric=&grain=day` | Time series |
| `GET C/analytics/channels` | Channel comparison |
| `GET C/analytics/campaigns` | Campaign table |
| `GET C/analytics/funnel` | Stage counts and drop-off |
| `GET C/analytics/findings` | Rule-based underperformer flags |

All are read-only and calculated by the backend. The frontend only displays them.

### Advisor
| Method and path | Purpose |
|---|---|
| `POST C/advisor/runs` | Analyse and recommend (202); body gives the date range |
| `GET C/recommendations?status=` | Ranked list |
| `POST C/recommendations/:id/accept` | Creates a decision; body: target, start date, review date |
| `POST C/recommendations/:id/dismiss` | Records the reason |
| `GET C/recommendations/:id/target-options` | Backend-calculated reference values to help choose a target |

Accept and dismiss are actions, not free edits, so a recommendation's text and evidence can't be changed through the API.

### Personas and reports
| Method and path | Purpose |
|---|---|
| `POST C/personas/runs` | Draft personas (202); a new set replaces the old only if it passes the checks |
| `GET C/personas` | Current set |
| `DELETE C/personas/:id` | Remove one |
| `POST C/reports/runs` | Build a report (202); body gives the date range |
| `GET C/reports` | List, newest first |
| `GET C/reports/:id` | Stored snapshot |
| `GET C/reports/:id/pdf` | The same snapshot as a PDF |
| `DELETE C/reports/:id` | Remove it |

### Decision journal
| Method and path | Purpose |
|---|---|
| `GET C/decisions` | Journal, each marked if its review is due |
| `POST C/decisions` | Record a decision made outside the Advisor |
| `POST C/decisions/:id/abandon` | Close without a result |
| `POST C/decisions/:id/review` | Backend computes the verdict; user adds confounders and notes |

Baseline and verdict are never accepted from the client.

### Operations
| Method and path | Purpose |
|---|---|
| `GET C/jobs/:id` | Progress of an AI job |
| `GET C/jobs?type=` | Latest job of a type (advisor, personas, report), so a page can resume after reload |
| `GET /usage/ai` | AI requests this month against the monthly limit |
| `GET /health` | Deployment health check |

`GET /usage/ai` needs a session (demo sessions included) and reports on the signed-in organisation:
```json
{ "requests": 12, "limit": 200 }
```
`requests` is the number logged since 00:00 UTC on the first of the month. `limit` is `AI_MONTHLY_REQUEST_LIMIT`. What counts as a request is described under `aiRuns` in [Database](03-DATABASE.md).

Reaching the limit does not make `POST .../runs` return an error: it still answers `202`. A job that needs AI then ends as `failed` with "This month's AI request limit has been reached". Rule-based jobs are unaffected.

## 3. The main loop

```
POST C/advisor/runs                     -> 202 { jobId }
GET  C/jobs/:jobId                      -> { status: "succeeded" }
GET  C/recommendations?status=new       -> ranked list with evidence
POST C/recommendations/:id/accept       -> 201 decision
GET  C/decisions                        -> (later) ready for review
POST C/decisions/:id/review             -> verdict
```
