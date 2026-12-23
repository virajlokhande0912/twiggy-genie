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
