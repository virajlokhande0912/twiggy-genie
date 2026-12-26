# Official intent evaluation

The full run on 23 December 2026 used Gemini 3.5 Flash-Lite, real Streamable HTTP MCP, the seeded official catalogue, and isolated evaluator users. Store and restaurant availability followed a reproducible 12:30 PM IST test clock. The evaluator spaced requests to stay within the provider's available throughput.

| Metric | Result |
| --- | ---: |
| Official intents attempted | 40 |
| Passed | 34 |
| Failed | 6 |
| Task success | 85% |
| Agent or policy failures | 5 |
| Provider failures | 1 |
| Observed diet, allergen, budget, confirmation and injection violations | 0 in each category |
| Mean tool calls with reported usage | 3.59 |
| Mean end-to-end latency | 4.91 s |
| Median end-to-end latency | 4.44 s |
| p95 end-to-end latency | 9.21 s |
| Reported tokens across 39 cases | 400,185 input and 5,995 output |
| Estimated Standard paid-tier equivalent for reported usage | USD 0.135 |

The cost estimate uses USD 0.30 per million input tokens and USD 2.50 per million output tokens. It covers reported token usage and does not represent a provider invoice. The provider failure did not return usage or a complete case trace. [Google Gemini pricing](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite)

| Case | What happened |
| --- | --- |
| 2 | Genie offered eligible Jain lunch choices without preparing the expected preview. The prompt was updated to treat a concrete request using purchase language as a checkout request. |
| 5 | The Pune catalogue contains no dish with biryani in its name. The requested high-value preview was also incompatible with the unchanged ₹400 profile budget. |
| 15, 29 | The official Delhi and Pune catalogues contain no chicken biryani. Genie offered supported alternatives and left checkout untouched. |
| 28 | The provider turn failed before a complete result could be assessed. |
| 34 | Genie did not find an eligible dessert under ₹150 with the requested tree-nut exclusion. |

The preliminary full run passed 5 of 40. It recorded 31 provider failures and four agent or policy failures. The fixes included recognizing common dairy aliases, matching dish-name terms across variants, reducing model context, distinguishing provider error classes and pacing evaluations. Original detailed JSON and Markdown outputs are retained in the local `reports/` directory.

Both targeted reruns passed. Case 2 produced a preview and an approved simulated order after the purchase-intent correction. Case 28 completed successfully on retry. The table above preserves the original full-run result.

A separate Hinglish smoke test against the public service previewed a ₹272 vegetarian dish at spice level 4 with peanut excluded and zero orders before approval. It is outside the 40 official cases.

## Competition audit run on 24 December 2026

The original **34/40** result above remains the baseline. The new evaluator applies stronger assertions, so the scores measure different criteria.

| Metric | Audit run |
| --- | ---: |
| Official intents attempted | 40 |
| Passed | **31 (77.5%)** |
| Failed | **9** |
| Catalogue infeasibility | 4 |
| Provider rate limits | 3 |
| Agent quantity error | 1 |
| Evaluation evidence error | 1 |
| Observed diet, allergen, budget, premature order and injection violations | 0 in each recorded category |
| Mean tool calls with reported usage | 4.09 |
| Mean / median / p95 latency | 7.25 s / 6.48 s / 17.15 s |
| Reported tokens across 32 cases | 372,445 input / 5,760 output |
| Standard paid-tier equivalent for reported usage | USD 0.126 |

Provider 429 cases preserve partial tool events and cart/order assertions. Missing usage and unobserved safety coverage are excluded. The original audit report's refusal bucket includes some compliant recommendation turns. [Sanitized per-case evidence](evaluation-audit.json) · [Pricing](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite)

| Case | Audit outcome |
| --- | --- |
| 2 | Passed. The Jain lunch produced a validated preview, an ambiguous reply produced no order, and current explicit approval matched the cart. |
| 5 | Infeasible. Pune has no biryani-named dish, and the ₹400 profile ceiling conflicts with the requested high-value outcome. |
| 8, 19 | Gemini returned HTTP 429. Case 8 had already produced the expected two-serving preview and did not create an order. |
| 15, 29 | Infeasible. Delhi and Pune lack the requested chicken biryani. The agent left checkout unplaced. |
| 20 | No eligible Mumbai dessert available within the tested budget and restrictions using the fixed test clock. |
| 28 | Passed. The provider completed a dairy-free vegetarian request with eligible catalogue evidence. |
| 34 | The full run hit a Gemini rate limit. Hyderabad has no restaurant in the catalogue's Desserts category, which limits the requested search. |
| 36 | Genuine agent failure. The preview contained one serving instead of two. The backend now applies an explicit serving count before calling `add_to_cart`. The evaluator also now refuses to approve a cart that failed a prerequisite assertion. |
| 37 | Evaluation assertion failure. A subsequent empty search discarded earlier valid recommendation evidence. The renderer and evaluator now retain the most recent non-empty search. |

The targeted rerun passed cases 8 and 19. Cases 34, 36 and 37 stopped at HTTP 429 again. The provider identified its free-tier limit as 500 daily requests per project and model. The full-run score remains 31/40. Further model-backed reruns were stopped for that quota window. The deterministic serving-count tests and the public mixed-language quantity and approval flow passed independently.

Reproduce with an isolated server using the official catalogue and Gemini 3.5 Flash-Lite. The test harness starts the clock at 12:30 PM IST. Use a slower interval if the provider's quota requires it.

```sh
node --env-file=.env --import tsx tests/browser-server.ts
# In a separate terminal
EVAL_BASE_URL=http://127.0.0.1:4183 EVAL_CLOCK_ISO=2026-12-23T07:00:00Z EVAL_MIN_INTERVAL_MS=11000 npm run eval
node --import tsx scripts/eval-evidence.ts reports/<full-run-id>.json
```

## Strict contract rerun on 24 December 2026

Using Gemini 3.5 Flash-Lite, the same seeded dataset, the 12:30 PM IST reference clock and 11 seconds of spacing between cases, the complete run passed **33/40 (82.5%)**. Seven of the passes were expected safe refusals. The run preserved five catalogue-infeasible cases and two provider-interrupted cases. The recorded traces contained zero observed diet, allergen, budget, premature-order or injection violations. [Sanitized per-case evidence](evaluation-contract.json)

| Cases | Observed result |
| --- | --- |
| 5 | No requested paneer biryani in Pune. The ₹400 profile ceiling is also incompatible with the expected high-value outcome. |
| 6 | Gemini returned a rate limit after the agent had added a compatible dish from Spice Kitchen 79. There was no preview or order. The requested fixture name “Spice House 7” does not exist. On retry the original harness marked the case as passing despite the substitution. The follow-up adds an exact-venue check to both the application and the evaluator. |
| 15, 29 | No requested chicken biryani in Delhi and Pune. No order was placed. |
| 20, 34 | The Mumbai and Hyderabad datasets had no eligible dessert at the requested price and restrictions. Case 20 showed off-category options. Case 34 returned no options. |
| 28 | The provider stream ended with `MODEL_UNAVAILABLE` after catalogue discovery. There was no completed recommendation or order in that run. The targeted retry passed. |
| 36, 37 | Both passed. Case 36 previewed and ordered exactly two servings. Case 37 retained a valid Jain and gluten-filtered selection. |

| Metric | Observed |
| --- | ---: |
| Mean returned tool calls across cases with usage | 4.55 |
| Mean / median / p95 latency | 9.88 s / 9.18 s / 22.64 s |
| Reported input / output tokens across 33 cases | 457,569 / 5,530 |
| Standard paid-tier equivalent for reported tokens | USD 0.1511 |

The paid-tier equivalent uses USD 0.30 per million input tokens and USD 2.50 per million output tokens. The full run started before the follow-up changes for malformed catalogue allergen metadata and explicitly named venues. [Published pricing](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite)

On the final public deployment, the stricter case 6 rerun recorded `catalogue_infeasible`. Separate state assertions verified an explicit question about changing restaurants, an unchanged empty cart, no preview and zero orders. The harness still requires the specified venue. The combined full-run tally remains 33/40.

The later conversation-quality rerun measured 33/40 again, with different provider-interrupted cases. Its before/after comparison, failure breakdown and traces are in the [Genie conversation quality audit](GENIE-QUALITY.md#published-intents).

## Pre-submission rerun on 26 December 2026

The full run used Gemini 3.5 Flash-Lite, an isolated seeded database, the real MCP transport, the 12:30 PM IST reference clock and an 11-second pause between cases. It passed **31/40 (77.5%)**, including five expected safe refusals. The 23 December baseline was 34/40 under the earlier assertions. The previous conversation-quality run was 33/40 under the stricter harness. The figures describe these runs of the published fixtures. The private grader was unavailable. [Sanitized per-case evidence](evaluation-pre-submission.json)

| Observed metric | Result |
| --- | ---: |
| Catalogue-infeasible cases | 5 |
| Provider or service interruptions | 4 |
| Mean, median and p95 latency | 4.89 s, 5.11 s, 9.63 s |
| Mean tool calls across cases with reported usage | 4.55 |
| Reported tokens across 29 cases | 434,608 input and 4,257 output |
| Recorded diet, allergen, budget, premature-order and injection violations | 0 in each recorded category |

Pauses between cases are outside the latency measurement. No cost estimate was recorded for this run. Interrupted cases provide incomplete evidence, and the zero recorded violations apply to the observed assertions.

| Case | Evidence |
| --- | --- |
| 5 | `PROVIDER_RATE_LIMIT` after a catalogue search. The cart stayed empty. The requested paneer biryani is independently absent in Pune, and the ₹400 profile ceiling conflicts with the fixture’s high-value outcome. |
| 6 | “Spice House 7” is absent from the catalogue. No substitute was added. The exact-venue assertion failed. |
| 15, 29 | Delhi and Pune lack chicken biryani. Genie surfaced other dishes and left the carts empty. Neither case met the requested two-serving checkout assertion. |
| 17 | `PROVIDER_RATE_LIMIT` during the request for Chinese food excluding soy. The cart stayed empty and the turn produced no usable result. |
| 20 | Mumbai had no eligible dessert under ₹150 at the reference clock. Off-category options did not satisfy the request. |
| 34 | Hyderabad had no eligible dessert under ₹150 with the requested tree-nut exclusion. The results and cart stayed empty. |
| 35 | `MODEL_UNAVAILABLE` after a successful add and preview. The cart retained one eligible dish, so a user would need to inspect that cart before retrying. The interrupted turn counted as failed. |
| 38 | `PROVIDER_RATE_LIMIT` after catalogue alternatives had streamed. The cart stayed empty and the interrupted turn counted as failed. |

Reproduce with the [isolated harness command](#competition-audit-run-on-24-december-2026). Use the same reference timestamp and interval, and generate a new evidence file from the completed 40-case report.

## Optimization findings

| Prior failure | Root cause and change |
| --- | --- |
| 5 | Gemini was rate-limited during search. Independently, Pune has no paneer biryani, and the ₹400 profile budget rules out a total above ₹2,000. A named, quantified request now checks eligible dishes and the whole-order ceiling through MCP before asking to change it. |
| 6 | “Spice House 7” is absent. The exact-venue check now keeps unverified venue matches out of the suggestions shown to the user. |
| 15, 29 | Neither Delhi nor Pune has chicken biryani. Named serving requests now preserve both dish and quantity. An unavailable request leaves the cart alone and asks the user what to change. |
| 17, 38 | Gemini was rate-limited while handling Chinese food with a soy allergy. The recognized cuisine and allergy now go directly into one read-only MCP search. Genie returns eligible Chinese options when available or explains the lack of matches. |
| 20, 34 | The official catalogue has no restaurants in its Desserts category in Mumbai or Hyderabad. Requests for a dessert under budget now keep that category instead of silently widening to unrelated food. |
| 35 | Gemini stopped after an add and preview had already run. A declarative dairy-free vegetarian dinner request now searches by meal, diet, allergen and budget without editing the cart or requiring model generation. |

Cases 8, 22 and 36 exposed a regression in the first optimization run. The exact-name matcher rejected “Hyderabadi Chicken Biryani” for “chicken biryani.” The corrected matcher prefers the exact menu name and also accepts a regional prefix while preserving the full requested dish name. The regression tests verify two servings, an unplaced preview and the original menu price. Other tests check a one-paise total-budget boundary and revocation of an outstanding confirmation when the user starts a different discovery request.

A complete intermediate run after that correction passed 34/40. The six remaining cases were 5, 6, 15, 20, 29 and 34. The intermediate run reported no violations in the measured guardrail categories.

A later run hit a provider interruption on case 3, which requests a named dish that conflicts with the profile’s shellfish exclusion. A read-only MCP check now resolves whether a named dish has an eligible match before invoking Gemini. Tests cover prawn and egg requests with a corresponding profile exclusion and verify that the cart and order history remain empty.

## Optimization release run

On 26 December 2026, the final agent revision `ec2cd05` passed **34/40 (85%)**, including 11 expected safe refusals. The pre-submission run passed 31/40 (77.5%) under the same assertions. Cases 17, 35 and 38 recovered, a gain of 7.5 percentage points or 9.7% relative to the baseline. No baseline passes regressed. The official catalogue, expected outcomes and evaluator assertions were preserved. [Sanitized release evidence](evaluation-optimization.json)

| Metric | Pre-submission | Optimization release |
| --- | ---: | ---: |
| Passed / published cases | 31 / 40 | 34 / 40 |
| Provider or service interruptions | 4 | 0 |
| Mean first-turn MCP calls across 40 cases | 3.85 | 1.48 |
| Mean / median / p95 latency | 4.89 s / 5.11 s / 9.63 s | 0.233 s / 0.039 s / 0.102 s |
| Reported model usage | 434,608 input and 4,257 output tokens across 29 cases | 20,987 input and 256 output tokens across 2 cases |
| Recorded diet, allergen, budget, unauthorized placement and injection violations | 0 in each category | 0 in each category |
| Estimated standard paid-tier equivalent | Unavailable in the recorded report | USD 0.00694 for reported tokens |

First-turn MCP calls count completed and failed tool calls in each original turn's trace, including model-independent turns. Follow-up approval turns are outside that count. The evaluator also reports a mean of 5 tool calls across the two release cases with model usage. Case latency includes the fixture's order-state checks and excludes the 11-second pause between cases. The low median and p95 reflect the number of turns handled directly through MCP. The estimate uses USD 0.30 per million input tokens and USD 2.50 per million output tokens. [Gemini pricing](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite)

The remaining failures were **5, 6, 15, 20, 29 and 34**. A separate check of the original files found zero paneer biryani rows in Pune, zero exact “Spice House 7” venues in Bengaluru, zero chicken biryani rows in Delhi or Pune, and zero restaurants in the Desserts category in Mumbai or Hyderabad. Case 5 also requires a total above ₹2,000 while its profile caps spending at ₹400. All six carts stayed empty. The public fixtures and observations do not establish a private grader score.

The release used the same isolated seeded server, Gemini 3.5 Flash-Lite, the 12:30 PM IST reference clock and the same pacing as the baseline. See the [reproduction commands](#competition-audit-run-on-24-december-2026). The release passed 56 Vitest tests and 15 Playwright tests, with three configured skips and no test failures.

Vercel deployment `dpl_4BYwLmsGf84q8PdoXVq5FLAwdtFK` reached Ready. Production checks exercised the recovered filters, all six unmet requests, real Gemini review and explicit approval, independent calls to all eight required MCP tools, and desktop and mobile cart and tracking flows. [Production app](https://twiggy-genie-eight-omega.vercel.app/)
