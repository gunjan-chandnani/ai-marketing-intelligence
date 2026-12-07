# 0002: Claude integration, personas and reports

## Decisions

| Decision | Reason | Cost of this choice |
|---|---|---|
| One evidence pack for advisor, personas and reports | The three features can't disagree about a number | A change to the pack affects all three prompts |
| One task runner for budget, logging, checks and retry | Safety rules live in one place | Features share the single-retry policy |
| Structured output with no numeric fields, plus a text check for quantities | The model has nowhere to put a figure | Some harmless sentences with numbers are rejected |
| Reports stored as frozen snapshots | A shared report must not change after a later import | Old reports keep old figures by design |
| PDF drawn on the server (PDFKit, embedded Inter) | Same output on every device, with the rupee sign; no headless browser to host | The PDF layout is maintained separately from the web page. Inter has no Indic scripts, so names in them won't render |
| Rule-based fallback goes through the same checks | The product works without a key and the demo costs nothing | Fallback text is generic |
| Percentage changes need at least 90% of days in the earlier period | A half-empty period made totals look like they jumped | New clients see no comparison for a while |
| Dismissed advice stays away for 30 days | It came straight back on the next run | A worsening problem is hidden from the advisor until then; it still shows on the Overview |

## Bugs fixed in this round

- Adding a campaign ID column to a later export created a second campaign and double counted.
- Changes and verdicts were calculated against partly empty periods.
- The first weekly point on long trends could be a part-week.
- Archived clients were still reachable by URL.
- A failed save could leave a recommendation marked accepted with no decision.
- Dismissed recommendations reappeared on the next analysis.
- Recommendations could be listed out of rank order.

## Not verified

- No call has been made to the live Claude API. Run `npm run ai:smoke` with a key, read the output, and adjust
  `apps/api/src/ai/prompts.ts` if the writing is generic or often rejected (change `PROMPT_VERSION` when you do).
- Deployment and the CI workflow have not run.
