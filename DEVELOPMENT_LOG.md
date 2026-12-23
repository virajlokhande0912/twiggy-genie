# Development log

## Workspace and catalogue

- Inspected an empty Git repository on Windows 11 with PowerShell 7, Node 24.13.1, npm 11.18.0 and Git 2.53.0.
- The sandbox could not resolve CloudFront or npm. The exact named competition archive already existed in Downloads. The public npm registry responded with escalated network access.
- Inspected the archive README and all 40 intent expectations before choosing the schema and the budget policy. Archive SHA-256 is `c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f`.
- Docker Desktop's PostgreSQL option was unavailable because its Linux engine was stopped. Chose shared PostgreSQL SQL with an embedded local runtime and a pooled production runtime.

## Commerce, MCP and browser verification

- The seed initially rejected 430 dishes rated zero on spice. The official JSON includes values from zero through five, so both the schema and validator now preserve that range. Two consecutive `npm run seed` runs returned 120 restaurants, 3,000 dishes, six cities and 40 intents.
- `npm test` initially found that the MCP client validated structured failures against the success schema. The tool output now supports typed data or an explicit code and message. The rerun passed all 11 checks, including official injected descriptions, ownership, concurrent placement and high-value approval.
- The official MCP Inspector CLI listed the tools and called `view_cart` using a token minted by `/api/eval/token`. Inspector reported zero schema portability errors and 31 advisory warnings.
- Playwright initially could not see the Chromium binary from the restricted Windows sandbox. A subsequent run exposed the signup select label issue. With the browser available and the labels corrected, both desktop and mobile completed real signup, catalogue search and explicit checkout. The application screenshots came from that run.

## Gemini and hosted setup

- Gemini 2.5 Flash accepted model metadata requests and returned HTTP 404 for generation. A real request to Gemini 3.5 Flash-Lite succeeded. The local model configuration and evaluation run used the working model.
- Early Gemini smoke cases were able to preview orders and then failed on approval because the browser test server used a fixed commerce clock while agent approval used wall time. Both now use the same clock. Case 1 passed in the subsequent live evaluation.
- The first full evaluation recorded 5 passes across 40 attempts. It classified 31 as provider failures and four as agent or policy failures. The trace showed that model-generated ingredient lists were applied as unverifiable allergens and overconstrained some dairy-free searches. Added canonical dairy aliases, tightened tool guidance and improved multiword dish search. The next run spaces requests and classifies rate limits separately.
- Created the Vercel Express project and applied the initial migration to the dedicated Supabase project's private schema. The Supabase and Vercel connection secrets are kept in ignored local environment files and server-side production settings.
- Seeded and verified Supabase independently with 120 restaurants, 3,000 dishes, six cities and zero orphaned dishes. The configured administrative Session pooler returned `28P01`; the dedicated least-privileged app login worked using the Supabase CA and certificate verification. A local Express process backed by hosted Supabase minted an evaluator token, discovered 12 MCP tools and successfully invoked `view_cart`.
- The Vercel Express preset built the React files but routed them into the function. Switched to the Vite preset and a dedicated Node function for API traffic so Vercel can serve the static build. The first function layout matched flat URLs and returned a platform 404 on nested REST routes. Added explicit rewrites through a fixed function entry point.
- The paced full evaluation passed 34 of 40 with zero observed safety violations in measured cases. The Jain lunch order and the provider-failed case both passed their targeted reruns. The live Chromium test streamed a real Gemini response, showed an actual checkout preview, verified an empty order history before approval and placed the simulated order after the click.
- The public GitHub repository was created on 23 December 2026. Git authorization was verified against the connected user without printing credentials.
- External HTTPS verification on Vercel confirmed the frontend and health check, evaluator token issuance, authenticated REST search and MCP tool discovery. MCP Inspector invoked `view_cart` with a production evaluator token. A production Gemini test showed an order preview with zero pre-approval orders, accepted explicit approval, and delivered an authenticated tracking event over SSE.
- The deployed relay initially passed two internal routing parameters into the REST filter validator. The final adapter strips these parameters while preserving user filters. The end-to-end public smoke test passed on the corrected deployment.
- The first live Hinglish test met budget and allergy requirements but selected a dish below the requested spice level. Added deterministic spice bounds and Hinglish budget and allergy parsing. The public rerun previewed a ₹272 vegetarian dish at spice level 4, excluded peanut, and placed no order before approval.
- Final automated verification passed 14 Vitest checks, desktop and mobile checkout tests, and the separate real-Gemini Chromium test. Vercel runs a daily public health check.
