# Product Requirements Document

**Product:** AI Marketing Intelligence Platform
**Status:** Final draft, awaiting approval
**Date:** 7 December 2026

## 1. Summary

A marketing decision system for small Indian digital marketing agencies. It turns campaign data into recommendations backed by evidence, records what the agency decided, and later shows what happened.

> **Evidence → Recommendation → Decision → Outcome → Better next recommendation**

## 2. Problem

A small agency manages several clients and repeatedly has to answer:

1. Where is this client's money being wasted?
2. What should we do next, and why?
3. Did last month's change work?

Dashboards answer part of the first. Content generators answer none. The reasoning behind decisions usually lives in chats and memory, so the third often goes unanswered.

## 3. Users

| User | Role in the product | When |
|---|---|---|
| Agency owner | Oversees all clients, controls AI spend | MVP |
| Account manager | Imports data, reviews advice, records decisions | MVP (same permissions as owner at first) |
| Larger business with its own teams | Roles, per-client access, audit log | Later |

## 4. Marketing concepts used in this product

| Concept | Meaning | Where it appears |
|---|---|---|
| **Funnel** | The path from seeing an ad to paying: impression → click → lead → qualified lead → customer | Funnel view, diagnosis |
| **CTR** | Share of impressions that were clicked. Signals whether the ad and audience fit | Analytics |
| **CPC** | Cost of one click | Analytics |
| **CPL** | Cost of one lead (a person who showed interest) | Main metric for lead-generation clients |
| **CAC** | Cost of winning one customer | Business health |
| **ROAS** | Revenue per rupee of ad spend. It is not profit: margin is ignored | E-commerce clients |
| **Attribution** | The rule deciding which ad gets credit for a sale. Each platform claims credit its own way, so adding platforms' revenue can count a sale twice | Warning shown on channel comparisons |
| **Persona** | A description of a typical buyer. Until tested, it is a guess | Intelligence |
| **Baseline** | The metric's value before a change | Decision journal |
| **Confounder** | Something else that moved the metric, such as Diwali sales, a price change or a competitor offer | Outcome review |

## 5. Evidence rules (the heart of the product)

### 5.1 Three kinds of information

| Tag | Definition | Example | Created by |
|---|---|---|---|
| **Measured** | Calculated by the backend from imported data | "Meta CPL was ₹412 over 1 to 30 November" | Metrics engine only |
| **Sourced** | Stated by a named source, with a date. Two kinds: client-provided, or a web page with URL | "Client says most buyers are in Pune" | User in the MVP; web research later |
| **Hypothesis** | Reasoning or assumption not yet shown to be true | "The creative may be tiring the audience" | AI or user |

Sourced means "someone said this", not "this is true". The UI shows who and when.

### 5.2 Rules for recommendations

1. An **optimisation** recommendation must cite at least one Measured item.
2. An **experiment** recommendation (for example, a new client with little data) must cite at least one Measured or Sourced item and is labelled as an experiment.
3. A recommendation supported only by hypotheses is rejected.
4. If the data is too thin, the Advisor says so and lists what is missing. Showing nothing is a valid result.
5. Evidence values are frozen when the recommendation is created, so later imports don't silently change its justification.

### 5.3 Rules for numbers

| Number | Who produces it |
|---|---|
| Metrics, totals, changes | Backend metrics engine |
| Spend at stake, ranking, evidence strength | Backend rules |
| Target value for a decision | The user, helped by reference values the backend calculates |
| Outcome verdict | Backend rules |
| Text explaining and suggesting actions | AI, which refers to figures by ID and does not type them |

The backend rejects AI text that contains typed figures. This check catches digits, not every way of wording a quantity, so the evaluation set also tests for it.

## 6. Core journey

1. Sign up (or open the demo).
2. Add a client and fill in the business profile.
3. Generate audiences and personas, then edit them.
4. Import campaign data from CSV.
5. Review KPIs, channels, funnel and flagged campaigns.
6. Run the Advisor and read the evidence.
7. Accept a recommendation: choose metric, target, start date and review date.
8. At review time, see the observed change and add notes.
9. The next Advisor run takes past outcomes into account.

## 7. MVP requirements

| ID | Requirement | Acceptance criteria |
|---|---|---|
| R1 | Accounts | Register, log in, log out; passwords hashed; session cookie |
| R2 | Client workspaces | Create, edit, archive; no organisation can see another's data (automated test) |
| R3 | Demo workspace | Opens without sign-up, read-only, clearly labelled as sample data |
| R4 | Business profile | Industry, offer, price band, locations, goals, monthly budget, primary metric |
| R5 | Personas and opportunities | Generated, editable, tagged Hypothesis |
| R6 | Manual sources | Add a client statement or a web link with quote and date |
| R7 | CSV import | Column mapping, date format choice, preview, row-level errors, no double counting on re-import |
| R8 | Dashboard | KPIs with comparison to previous period; trend, channel and funnel charts |
| R9 | Underperformer flags | Rule shown in plain language; not raised below minimum sample size |
| R10 | Advisor | Ranked recommendations with evidence tags and strength; follows section 5 |
| R11 | Decision journal | Baseline, target, start date, review date, status |
| R12 | Outcome review | Backend verdict: met, partly met, not met or inconclusive; user adds confounders and notes |
| R13 | AI cost control | Every call logged; monthly cap per organisation |

**Not in the MVP:** competitor research, campaign content generation, automation, CRM, ad platform connections, billing, teammate invitations, chat, email notifications.

## 8. India-specific requirements

- Currency defaults to **INR**, stored in paise, formatted the Indian way (₹1,00,000).
- Timezone defaults to **Asia/Kolkata**.
- CSV import asks for the date format, because 03/04/2026 is ambiguous.
- Date presets include the Indian financial year (April to March).
- Each client records whether spend figures **include GST**, since exports and invoices can differ. Mixed bases are not compared silently.
- Outcome review offers festive season and sale events as confounders.
- The MVP stores only aggregated campaign data, with no end-customer personal details. India's data protection law (DPDP) needs review before the lead features are built.

## 9. Experience and design

**Qualities:** calm, dense but readable, one obvious next action per screen.

| Screen | Purpose |
|---|---|
| Agency home | All clients, which need attention, reviews due |
| Client overview | KPIs, top recommendation, open decisions |
| Analytics | Explore channels, campaigns and funnel |
| Advisor | Recommendation, evidence and next step side by side |
| Decision journal | Timeline of decisions and outcomes |
| Intelligence | Profile, personas, opportunities, sources |
| Data | Imports and their errors |

**Design system:** sidebar plus client switcher; Inter with tabular numerals; neutral base with one accent; evidence tags that differ by **label and icon**, not colour alone; light and dark themes; every screen has loading, empty and error states; works from 360 px wide.

## 10. Quality requirements

- Dashboard under 2 seconds on demo data with a warm server.
- Keyboard accessible, with sufficient contrast.
- Metric, rule and outcome logic fully unit tested.
- Secrets only on the server.

## 11. After the MVP

1. Competitor change tracking (adds web-sourced evidence automatically).
2. Campaign studio.
3. Lead automation and optional n8n webhooks.
4. Anomaly detection and budget simulator.
5. Ad platform connectors, team roles.

## 12. Success measures

- A visitor reaches an evidence-backed recommendation in under 2 minutes.
- The Advisor finds the problems deliberately planted in the demo data.
- At least 3 people try it, ideally including someone who works in marketing.
