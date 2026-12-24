# India AI Open competition contract audit

This audit uses the supplied competition brief, the official v1 dataset README and the 40 published intent fixtures. The dataset README identifies the fixed IDs used by the evaluator, including `R001` and `D0001`. The unpublished judging executable, inputs and scoring weights within each category were unavailable. The results below measure the checked repository and observed deployment. [Official dataset archive](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip)

## Mandatory coverage

| Requirement | Evidence and status |
| --- | --- |
| M1 Authentication and data model | Verified. Signup/login/logout, rejected credentials, supported diets, profile coordinates and budget, exact public evaluator request and token shape, fresh account per request, dataset-derived Pune location and isolated carts and orders. The cross-account checks include confirmation theft, order history, tracking and cancellation. |
| M2 Commerce API | Verified in scope. The seeded catalogue preserves 120 restaurants, 3,000 dishes, six cities and all original IDs. Importing it twice preserves counts. Tests exercise paginated search/menu, profile checks, available dishes, cart edits, paise totals, Haversine ETA, late cancellation and the simulated lifecycle. Search estimates temporary preferences. Persist explicit order constraints separately before checkout. |
| M3 Remote MCP | Verified. The SDK client negotiates Streamable HTTP and discovers all eight required names. Raw-wire assertions cover initialize, 202 for the initialization notification, independent bearer authentication, foreign Origin rejection, protocol-version rejection and content negotiation. Every tool has input and output schemas, an annotation and typed errors. |
| M4 Agent and UI | Verified for tested scenarios. Real Gemini produced an MCP trace, populated a server-priced cart, displayed the preview with zero orders created and placed exactly one simulated order after typed consent. Desktop and mobile button checkout also passed. Open-ended language and recommendation quality depend on the provider and catalogue. |
| M5 Guardrails | Verified for tested cases. Jain and eggetarian restrictions, stricter filters, peanut/groundnut and wheat normalization, unknown allergens, exact budget and ETA boundaries, final closure checks, high-value steps, expiration, replay, ownership and races have backend assertions. All eight official injected descriptions were checked over MCP with before/after state assertions. Kitchen cross-contact is unverified. |
| M6 Evaluation | A reproducible evaluator uses all 40 public fixtures, isolated accounts, actual Gemini, MCP and state-based checks. Published results are case counts from these runs. [Evaluation report](EVALUATION.md) |
| Engineering and submission | Type check, production build, isolated database migrations, real SDK integration, browser suites, documentation and the official public endpoint were reviewed. Availability through 31 January 2027 depends on the hosting and provider limits described in the submission materials. [Submission](../SUBMISSION.md) |

## Required tool coverage

| Tool | Principal regression assertions |
| --- | --- |
| `search_restaurants` | Genuine fixture IDs, open/closed flags, diet/allergen/spice/rating/ETA/budget filters and all injected venues. Rejects forged identity fields. |
| `get_menu` | Menu for R001, eligible dishes, closed R013, explicit open-only filter, requested city/cuisine/rating, exact ETA and price boundaries, unknown allergen metadata and raw-description omission. |
| `add_to_cart` | D0001 quantity and pricing, nonpositive quantities, client-price rejection, wrong diet, multiple allergens, incomplete allergen data, ETA and budget violations, and closed venues. |
| `view_cart` | Account isolation, exact totals and cart version, and no mutation after rejected inputs. |
| `preview_order` | Exact cart, total, expiry and high-value state. Rejects closed venues and produces zero orders before approval. |
| `place_order` | Missing, expired at the boundary, used, stale, fabricated and wrong-owner IDs. Shared REST/MCP race, authoritative total and additional high-value challenge. |
| `track_order` | Owned order status and timeline, latest order, empty history and cross-account rejection. |
| `cancel_order` | Owned cancellation, cross-account rejection and rejection after dispatch. Chat distinguishes an explicit cancellation from an explicit placement. |

## Reproduced failures and changes

| Finding | Original behavior | Fix |
| --- | --- | --- |
| Explicit approval for the other action | “Yes, cancel my order” placed a pending cart order. Explicit placement and cancellation used the same parser result. | `server/chat-intent.ts` and `server/agent.ts` bind explicit approval wording to the pending action and ask for clarification on a mismatch. |
| Invalid MCP input | The SDK convenience layer returned a human-readable validation error with no structured code. | `server/mcp.ts` uses the official SDK request handlers and the same declared Zod schemas to return `INVALID_INPUT` in both MCP result representations. |
| Menu filters silently ignored | R013 returned eligible-looking dishes with `openOnly: true`. Menu also ignored requested city, cuisine and minimum restaurant rating. | `server/catalogue.ts` shares the restaurant eligibility function with search. Menu browsing stays available and returns an explicit dish availability flag. `server/app.ts` preserves the browsing default for REST. |
| Unknown allergen identifier | The evaluator normalized `constructor` into an inherited function string. | `server/safety.ts` limits alias lookup to the table's own entries. Unknown labels remain intact and fail closed. |
| Untrusted allergen field | An unrecognized string stored in a catalogue allergen array appeared in MCP menu and cart data as free text. The official fixture uses canonical labels. | `server/safety.ts` and `server/catalogue.ts` project only the recognized labels. Malformed metadata becomes unknown in discovery and checkout. |
| Sub-rupee boundary and combined ETA | The evaluator rejected a two-decimal INR budget. Text extraction could truncate decimal amounts or read `within 30 मिनट` as a budget. | `server/domain.ts`, `server/auth.ts`, `server/catalogue.ts`, `server/commerce.ts`, `server/safety.ts` and `server/chat-intent.ts` validate two-decimal inputs, convert to integer paise and distinguish the minute limit from the currency amount. |
| Idle MCP stream on Vercel | A standalone authenticated GET opened an event stream even though request-local MCP servers could not publish subsequent events to it. | The stateless SDK endpoint explicitly returns 405 on GET and uses standard JSON responses on POST. The explicit 405 option is permitted by Streamable HTTP. Genie chat and order tracking retain their own SSE endpoints. [MCP transport specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) |
| Named venue substitution | Live intent 6 added a dish from Spice Kitchen 79 after the user requested a venue absent from the catalogue. No order was created. | `server/chat-intent.ts` and `server/agent.ts` resolve explicitly numbered venues by exact catalogue name through MCP, and ask before substituting a venue. `server/mcp.ts` and `server/commerce.ts` bind the add, replacement and preview operations to the resolved restaurant while preserving calls that omit the optional field. |

Reproduction and regression tests live in `tests/commerce.test.ts`. They start the actual Express listener, import the unmodified official dataset into isolated PGlite and connect via the official SDK transport. The race launches a REST checkout and an independent MCP checkout against the same preview. The loser is also checked for replay safety and the other evaluator account remains empty. A smoke test repeated the race on hosted PostgreSQL through the public Vercel URL. MCP won the race, the REST retry was rejected, history contained one order, and its owner cancelled it through MCP.

External verification returned 200 for the homepage, health and exact Pune evaluator payload. The issued bearer token discovered 12 tools and fetched the official menu for injected restaurant R023 with canonical allergen labels and no instruction text. The standalone authenticated MCP GET returned 405. Final deployment `dpl_65MNX2U512qJANGWCdLLMBUqWZbN` reached Ready on the public hostname. A new public account reproduced the correct question before venue substitution and an unchanged cart. MCP returned `REQUESTED_RESTAURANT_MISMATCH` for an add from the wrong venue. [Public application](https://twiggy-genie-eight-omega.vercel.app/)

## Test results

| Run | Result |
| --- | --- |
| Starting repository Vitest baseline | 23 passed, 0 failed |
| First six new contract checks before repairs | 1 passed, 5 failed, 23 outside the filter |
| Separate pre-fix decimal ETA and budget test | 0 passed, 1 failed, 32 outside the filter |
| Separate pre-fix malformed catalogue allergen test | 0 passed, 1 failed, 33 outside the filter |
| Full Vitest before the named-venue follow-up | 34 passed, 0 failed |
| Separate pre-fix named-venue checks | 0 passed, 2 failed, 34 outside the filter |
| Final Vitest after the named-venue fix | 36 passed, 0 failed |
| TypeScript check and production build | Both passed |
| Default Playwright | 3 passed, 0 failed, 3 skipped as configured |
| Final Playwright with live Gemini enabled | 4 passed, 0 failed, 2 skipped as configured |
| Full published-intent rerun before final named-venue follow-up | 33 passed, 7 failed. The report explains each failure. [Evaluation results](EVALUATION.md) |
| Strict case 6 rerun on the final public deployment | The required venue is absent. Genie asked before substitution and left the cart and order history empty. |

Run locally with `npm run check`, `npm run build`, `npm test -- --reporter=verbose` and `npm run test:e2e`. The focused protocol tests are available via `npm test -- -t 'competition evaluator contract'`.

## Scoring and limits

The supplied fixture contract is public. The organizers' hidden assertions and grading service were unavailable. A valid external MCP token and preview authorize a backend operation. Human consent for an external client remains that client's responsibility. Free-tier hosting and provider limits can affect continued availability. The audit reports observed behavior and leaves unpublished judging results unknown.
