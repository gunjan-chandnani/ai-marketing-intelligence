# 0003: Move from Claude to Gemini, behind a provider interface

Date: December 2026. Replaces the vendor choice in 0002; its evidence design is unchanged.

## Decisions

| Decision | Reason | Cost of this choice |
|---|---|---|
| Google Gemini free tier, `gemini-3.5-flash-lite` at `low` effort | No spend, supports structured JSON output, and a far larger free daily allowance than `gemini-3.8-flash`, the first default | Request limits, and the data terms below. Writing quality has not been compared between models |
| Call the REST API with `fetch`, no vendor SDK | One request shape is needed; the adapter stays small and easy to test | New API features need hand-written fields |
| `generateContent`, not the newer Interactions API | Stateless and still supported | Google recommends Interactions for new code, so this may need to move |
| Only sample clients' data is sent by default | Unpaid terms allow training and human review, and forbid confidential or personal data | Real clients get rule-based text until the operator opts in |
| Request limit instead of a dollar budget | Free requests have no price, and the app can't know whether a key is billed | It does not cap money if billing is enabled |
| Claude adapter and SDK removed | Asked to replace the dependency | Restoring it means writing a new adapter; the old one is in git history (commit 0e02919) |

## Live verification

In December 2026, all three features passed `npm run ai:smoke` on the synthetic sample client, using
`gemini-3.5-flash-lite` at `low` effort:

- Growth advisor
- Customer personas
- Intelligence report

Earlier runs with `gemini-3.8-flash` at `medium` effort were unreliable: personas succeeded once, and other requests
ended in HTTP 503 (service unavailable) or the 180-second time limit. The free tier then allowed that model 20
requests a day in this project, against 500 for `gemini-3.5-flash-lite`. Google sets these limits and can change them.

A smoke test shows that the live service accepted the requests and answered in the expected form. It does not
measure writing quality or how reliably the service answers. The automated tests simulate Gemini's responses.
If you change a prompt, change `PROMPT_VERSION`.
