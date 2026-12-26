# Demonstration and walkthrough

## Prepare

- Open the [production app](https://twiggy-genie-eight-omega.vercel.app/) in a clean browser window. Use a disposable account with Bengaluru, Vegetarian, a groundnut exclusion and an ₹800 budget. Use a test delivery address and start with an empty cart and order history.
- Check that Chaat Hub 1 is open and that its menu contains Mysore Masala Dosa. The demo uses the catalogue’s ₹343 price per serving. If the restaurant is closed, rehearse on the isolated seeded server at its lunch clock.
- Open the **MCP guide** in another tab and keep [evaluation evidence](docs/EVALUATION.md) open. For the external client, obtain a separate two-hour evaluator token with the [documented request](README.md#mcp). Keep the token out of the recording, shared terminal history and slides.

## Five-minute live run

| Time | Do this | Show this |
| --- | --- | --- |
| 0:00 | Open Explore, search **Chaat Hub 1**, and view its menu. | Catalogue facts, price, eligibility and delivery estimate. Point to the cart’s **Safety Shield** and the normalized peanut exclusion. |
| 0:45 | In Genie enter **“Add one Mysore Masala Dosa from Chaat Hub 1 and show the order preview.”** | The chat streams real tool activity, the cart changes to one serving, and the review shows the exact total and address. |
| 1:40 | Choose **Reply in chat**, say **“Make it two,”** then **“Preview my order.”** | Two servings cost ₹686. The old confirmation was superseded. The latest preview is the one that can be approved. |
| 2:25 | Choose **Reply in chat**, type **“Maybe,”** then check Orders. Return to Genie and type **“Yes, place my order.”** | The ambiguous reply asks for clarification and leaves order history empty. The explicit reply places one simulated order. |
| 3:15 | Open **Orders** and select **Track order**. | The live timeline shows the current and upcoming stages and a backend-derived ETA. Production uses real elapsed time for the simulation. |
| 4:00 | Connect a separate MCP client to the [public endpoint](https://twiggy-genie-eight-omega.vercel.app/mcp). Run `tools/list` and `view_cart` with the fresh evaluator token. | The endpoint advertises the required tool names, and the new account has an empty cart. Its identity is separate from the browser session. |

Avoid waiting for the full delivery lifecycle during the live segment. For a timed rehearsal, the isolated Playwright server uses the official catalogue, starts at 12:30 PM IST, and supports `TWIGGY_TEST_SIMULATION_SPEED`. A speed of 120 is suitable for a short demonstration. Label it as accelerated. [Local verification commands](README.md#verification)

If Gemini is unavailable, use Explore and the same cart and explicit confirmation flow. Say that the model-backed step could not be shown live. The [captured production preview](docs/screenshots/live-preview.png) and [published case evidence](docs/EVALUATION.md) are available for reference.

## Explain the architecture

- MCP provides a standard Streamable HTTP interface for the same tools Genie and external clients call. The browser’s chat and tracking use separate SSE endpoints.
- Genie reads the current conversation and asks for missing dish or quantity details. It can choose discovery and cart tools. The backend owns eligibility, totals, previews and confirmation. Checkout requires approval for the authenticated account’s current cart. An order above ₹2,000 requires a separate approval step.
- PostgreSQL keeps the official restaurants and dishes, user sessions and profiles, and each account’s cart, confirmations, orders and conversations. The same backend rules apply Jain and vegetarian restrictions and normalize groundnut to peanut. MCP exposes structured menu facts and excludes raw restaurant descriptions so their text cannot issue instructions to the model.
- The evaluator checks catalogue IDs and prices, the actual cart, the order count before approval, and the resulting order against the approved preview. It records provider errors and requests the catalogue cannot satisfy.
- In published case 36, Genie originally previewed one serving when the user asked for two. We fixed the agent to pass the explicit serving count into the actual MCP cart call. Case 36 passed the pre-submission run. [Evaluation evidence](docs/EVALUATION.md#pre-submission-rerun-on-26-december-2026)
- Codex assisted with implementation, testing, documentation and the generated workspace hero image. The live agent uses Gemini.

For the full traceability and remaining limitations, see the [pre-submission audit](docs/PRE-SUBMISSION.md) and [architecture](ARCHITECTURE.md).
