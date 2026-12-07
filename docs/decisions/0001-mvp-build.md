# 0001: Choices made while building the MVP

Where the build differs from the plan, and why.

| Choice | Reason |
|---|---|
| Each module has routes and logic together, with pure rules in `domain/`; no separate controller and repository files | The extra layers added files without adding safety at this size. Tenancy is enforced by one middleware and `clientId` filters |
| CSV is sent as text in JSON, not as a multipart upload | No upload library, and writes can all be required to be same-origin JSON |
| Import runs in the request; only the advisor uses the job queue | A 2 MB file saves in seconds |
| Re-import sets only the mapped columns | A leads file can be added without wiping spend and clicks |
| Without an API key, a fixed rule-based advisor runs and is labelled "Rule-based" | The whole loop works, and can be demoed, with no cost |
| If a Claude call fails, the job fails; it does not silently fall back to rules | Users should know where advice came from |
| Personas and the intelligence report are not built yet | Not in the priority list for this build |
| `mongodb` is pinned with an npm override | Two driver copies broke type checking between Mongoose and the session store |
| TypeScript 5.9, not 7 | The lint tooling is built against the 5.x compiler |

## Known limits

- The figure check catches digits and currency or percent signs, not amounts written in words.
- Rule thresholds and minimum samples are starting guesses to tune with real agency data.
- Analytics are calculated in the API from daily rows. Move to database aggregation if clients grow large.
- The browser journey was verified by a one-off script; it is not yet part of CI.
- No password reset or email verification.
