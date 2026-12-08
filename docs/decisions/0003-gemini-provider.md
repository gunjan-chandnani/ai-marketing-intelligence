# 0003: Move from Claude to Gemini, behind a provider interface

Date: December 2026. Replaces the vendor choice in 0002; its evidence design is unchanged.

## Decisions

| Decision | Reason | Cost of this choice |
|---|---|---|
| Google Gemini free tier, `gemini-3.8-flash` | No spend. Stable (not preview), free of charge, supports structured JSON output | Request limits, and the data terms below. Writing quality has not been compared with other models |
| Call the REST API with `fetch`, no vendor SDK | One request shape is needed; the adapter stays small and easy to test | New API features need hand-written fields |
| `generateContent`, not the newer Interactions API | Stateless and still supported | Google recommends Interactions for new code, so this may need to move |
| Only sample clients' data is sent by default | Unpaid terms allow training and human review, and forbid confidential or personal data | Real clients get rule-based text until the operator opts in |
| Request limit instead of a dollar budget | Free requests have no price, and the app can't know whether a key is billed | It does not cap money if billing is enabled |
| Claude adapter and SDK removed | Asked to replace the dependency | Restoring it means writing a new adapter; the old one is in git history (commit 0e02919) |

## Live verification

Checked with `npm run ai:smoke` on the synthetic sample client in December 2026, over two runs.

- **Customer personas: worked once.** Two personas were created and none were rejected by the evidence checks.
  The second run failed with HTTP 503 (service unavailable).
- **Growth advisor: not verified.** No successful live answer. One failure was confirmed as the 180-second time
  limit; the other run's cause was not recorded.
- **Intelligence report: not verified.** No successful live answer. It failed once with HTTP 503; the other run's
  cause was not recorded.

The tests simulate Gemini's responses, so they show how answers and errors are handled, not that the live service
will answer. Run `npm run ai:smoke` again to verify the other two features and to judge the writing. If you change
a prompt, change `PROMPT_VERSION`.
