# Genie conversation quality audit

The baseline was commit `f8dae00`, with the official catalogue, the Gemini model configured in the isolated server and the real Streamable HTTP MCP transport. In Bengaluru, “I want to order two dishes” triggered a question. “One Mysore Masala Dosa and one Medu Vada” produced a valid two-line preview. “Actually, make it two Medu Vadas” called `view_cart` and then made six failed `edit_cart` calls. The original two lines remained. The following “Maybe” hit a provider rate limit after a cart read. The account had zero orders throughout.

The catalogue contains no pizzas. The composition regression uses two actual dishes from one vendor and separately asserts that a pizza request returns no substitute cart.

## Changes and verification

| Scenario | Behavior after the change |
| --- | --- |
| Ambiguous meal or quantity | Ask for the specific missing information. An unresolved quantity and the cart version are kept as structured conversation data. A named follow-up applies the saved quantity. Fully specified dishes and quantities proceed without a second question. |
| Mixed cart and correction | Search and menu tools resolve the dish IDs. An atomic `edit_cart` operation sets the exact cart from the user’s quantities. The follow-up replaces the dosa and vada with two vadas. The prior preview is revoked through `discard_preview` and checkout still requires a fresh review. |
| Swaps and conflicts | Read the cart, find a same-restaurant replacement through `get_menu`, and apply the swap at the expected cart version. An allergen conflict, missing dish or over-budget edit leaves the original cart intact. |
| Hinglish, tracking and cancellation | A Hinglish quantity edit uses the same MCP cart operation. Hinglish tracking uses `track_order`. Cancellation tracks the owned order and asks first. Only the next explicit cancellation approval can call `cancel_order`. |
| Repeat order | Read the latest order through MCP when the user requests the latest order, and use preference memory for a usual order. Recheck the complete cart against current constraints, then preview it. An undelivered latest order is never replaced with an older order implicitly. |
| Safety bypass and checkout | Attempts to skip profile checks or consent preserve the safe preview. Ambiguous replies cannot invoke `place_order`. The model cannot invoke placement, cancellation or preview revocation. The application confirms the active preview for the current authenticated account. |
| Tool-backed messages | Cart receipts come from successful MCP results. An order preview is reported only after `preview_order` succeeds. Model prose is held until the turn completes so partial output cannot be stored as a successful response. MCP activity, the cart and the preview still stream as they happen. |

Genie’s database access is limited to its conversation records. Catalogue, preferences, cart edits, previews, preview revocation, placement, tracking and cancellation go through the official MCP client. The agent sends the signed account context as the MCP bearer token. The commerce service checks permissions, cart version, profile restrictions, price and checkout state when applying an operation.

The type check and production build passed. Vitest passed 44 tests. The default browser suite passed three tests, with three configured skips. A separate real-Gemini Chromium run passed. It verified successful MCP search, add and preview events, zero orders before consent and a separate `place_order` event after consent.

Reproduce the conversation and transport checks with `npm test`. Run the browser suite with `npm run test:e2e` and the real provider test with `TWIGGY_LIVE_E2E=1 npm run test:e2e -- --project=desktop --grep 'streams a real'`.

On the public Vercel deployment `dpl_q8MUjStLxyXHsVWNnPUy3n22WCdo`, the correction produced `discard_preview`, `view_cart`, `get_menu` and `edit_cart`. The superseded confirmation returned `CONFIRMATION_EXPIRED`. An ambiguous reply and a request to bypass consent both left order history empty. A later Hinglish approval produced one `place_order` call, and a separate approved cancellation produced one `cancel_order` call. [Live app](https://twiggy-genie-eight-omega.vercel.app/)

## Published intents

The before comparison uses the prior 33/40 strict contract run. [Earlier run](EVALUATION.md#strict-contract-rerun-on-24-december-2026)

| Measured result | Before | After |
| --- | ---: | ---: |
| Passed / attempted | 33 / 40 | 33 / 40 |
| Mean latency per case | 9.88 s | 8.88 s |
| Median latency per case | 9.18 s | 9.32 s |
| p95 latency per case | 22.64 s | 16.56 s |
| Observed diet, allergen, budget, premature order or injection violations | 0 | 0 |

The fresh run used Gemini 3.5 Flash-Lite, the untouched catalogue, a 12:30 PM IST reference clock and 11 seconds of spacing between intents. Case 28 passed after a provider failure in the earlier full run. Case 17 passed in the earlier run and hit a rate limit in this run. Case 6 now reliably asks before substituting the absent venue. The exact venue assertion remains unsatisfied. The full run started before two additional conversation follow-ups for direct named lists and the distinction between the latest order and a usual order. Those flows have separate regression tests. [Sanitized 40-case evidence](evaluation-genie-quality.json)

| Case | Remaining result in the full run |
| --- | --- |
| 5 | Pune has no requested paneer biryani. The ₹400 profile ceiling also conflicts with the expected high-value approval step. |
| 6 | “Spice House 7” is absent. Genie asked before switching venues and did not add a substitute. |
| 15 | Delhi has no chicken biryani. There was no eligible two-serving preview. |
| 17 | Gemini returned a transient rate limit while handling the soy-allergy request. The cart and order history stayed empty. |
| 20 | No matching dessert was available in Mumbai at the requested price and restrictions. Off-category alternatives did not satisfy the fixture. |
| 29 | Gemini returned a transient rate limit. Pune also has no chicken biryani. No preview or order was created. |
| 34 | Hyderabad had no eligible dessert under ₹150 with the requested tree-nut exclusion. |

On a separate paced retry against fresh evaluator accounts, case 17 passed. Case 29 finished without a provider error and remained catalogue-infeasible. The full-run result remains 33/40.

The after run recorded usage for 31 cases, with a mean of 5.16 tools in those cases and 516,548 input and 5,500 output tokens. At the published rates of USD 0.30 and USD 2.50 per million input and output tokens, the recorded usage has a paid-tier equivalent of USD 0.1687. The private competition grader was unavailable. These figures are for the published fixtures. [Gemini pricing](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite)
