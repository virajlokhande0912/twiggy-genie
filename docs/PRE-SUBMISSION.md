# Pre-submission audit

Audit date 26 December 2026. Production build `1769479` was Ready on Vercel and served the public hostname. The review used the original competition brief, the supplied v1 dataset and the published evaluator fixtures. [Live site](https://twiggy-genie-eight-omega.vercel.app/) · [Source revision](https://github.com/virajlokhande0912/twiggy-genie/commit/1769479)

| Area | Independently verified evidence |
| --- | --- |
| Build and hosting | `npm run check` and `npm run build` passed. Vercel reported Ready for production deployment `dpl_HZZhTZdNrdvowBpm9dynWyeqB6aX`. The public homepage and health endpoint returned HTTP 200. |
| Migrations and import | An isolated PGlite database applied the repository migrations and imported the original seed twice. Production had all five migrations, 120 restaurants, 3,000 dishes, six cities and zero orphan dishes. Every hosted restaurant and dish row matched the official fixture field-for-field. The runtime role could read catalogue rows and could not read the migration ledger. The ledger was verified separately through the Supabase project connection. |
| M1 authentication | Live signup, login and profile update passed. The public evaluator payload issued isolated identities. An explicit logout revoked the tested session. Local tests exercised bad credentials and scoped access to carts, confirmations and orders. |
| M2 commerce API | Live cities, catalogue search and menu matched the fixture. Preferences, conversations and group listing returned 200. The recommendation endpoint returned a weather observation and open eligible venues in Bengaluru. Invalid evaluator input returned 400, an unauthenticated profile returned 401, and an unknown API path returned 404. Production cart editing rejected stale reviews. An order above ₹2,000 was blocked without its separate challenge and placed after both approvals. |
| M3 MCP | An independent official SDK client opened Streamable HTTP, discovered 13 tools and called all eight required tools. The deployed endpoint returned 401 without a token and 405 for authenticated standalone GET. Budget rejection returned a structured error, the second account could not use the first account’s preview or order ID, and replay produced no second order. |
| M4 Genie and tracking | A live Gemini turn returned a server-priced preview. A quantity revision invalidated it. A fresh preview and “Maybe” left history empty, and the later explicit reply created one order. Separate SDK checkout returned a live SSE tracking update and accepted cancellation before dispatch. Local desktop and mobile checkout tests passed. The accelerated desktop test observed both notifications and delivery. |
| M5 guardrails | The production probes exercised peanut/groundnut normalization, a total-budget rejection, stale confirmation, ownership, replay and high-value approval. Isolated regression tests also covered all eight catalogued prompt-injection descriptions, malformed allergens, expiry, simultaneous REST/MCP checkout and late cancellation. |
| M6 evaluation | Gemini 3.5 Flash-Lite passed **31/40** published fixtures, including five expected safe refusals. Five cases were catalogue-infeasible and four were interrupted by the provider or service. [Latest evaluation and per-case evidence](EVALUATION.md#pre-submission-rerun-on-26-december-2026) |
| Production group ordering | Separate desktop and mobile browser sessions verified invite persistence, joining and leaving, member attribution, shared totals, rejection of guest review, and a single host-confirmed order. |

## Repository and verification

- Vitest passed **53 of 53**. Playwright with live Gemini reported **15 passed**, **3 desktop-only scenarios skipped on mobile**, and **0 failures**. Four focused Playwright checks passed again after the CSS cleanup. The secret scan checked 28 Git commits for configured credential values and tracked private paths and found none. The npm registry audit reported zero advisories for the production dependency graph at the time of the check.
- Removed stale CSS selectors from the retired cart drawer, single-line composer and old trace view, and an unused evaluator import. The app retains redacted service error events and real evaluation progress output.
- Corrected the documented simulation speed, MCP and SSE behavior, and submission evidence links. Repository-relative documentation links resolved and the checked external references returned HTTP 200. Refreshed the desktop, mobile and checkout screenshots from the public deployment. The three captures use synthetic identities and the checkout screenshot precedes approval.
- The submitted evaluator entry point, fixture assertions, required MCP names and tool argument schemas were preserved.

## Known limits

- One screenshot attempt hit a Gemini provider rate limit after catalogue discovery. The live Genie and SDK checkout probes had already passed separately. The final review screenshot uses deterministic catalogue checkout. The guide includes that fallback for a live demo.
- The official catalogue cannot answer some requests exactly. The report distinguishes those cases from provider interruptions and application failures. Private grading inputs and scores were unavailable.
- Voice controls were tested with browser speech fixtures. Physical microphone input and audible playback were outside the verified scope. The deployed password-recovery request returned HTTP 503 `RESET_UNAVAILABLE`. The reset flow passed locally with controlled email delivery.
- Orders, payments and restaurant fulfilment are simulated. Allergen data does not establish kitchen cross-contact safety. Delivery estimates without coordinates use the city’s catalogue centre.
- Availability during judging through 31 January 2027 remains subject to Vercel, Supabase and Gemini quotas and service conditions.

Rehearse the [five-minute walkthrough](../WALKTHROUGH.md), consult the [architecture](../ARCHITECTURE.md), and use the [submission links](../SUBMISSION.md).
