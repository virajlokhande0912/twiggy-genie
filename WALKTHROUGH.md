# Technical walkthrough

1. Open Explore and find a dish for the account's delivery city. The eligible catalogue comes from official IDs in PostgreSQL.
2. Add a dish and change its quantity. Show that the server calculates the item total and checks the whole cart, including dietary and allergen rules.
3. Review the preview. The displayed total, address, expiry and checks are tied to one cart version. Before approving, change the cart and show that the old confirmation cannot place an order.
4. Approve the current preview. Track the simulated lifecycle in Orders and observe live updates.
5. Create an evaluator token and use MCP Inspector to list tools and call `view_cart`. That request has a different owner and cannot see the browser user's cart.
6. With Gemini configured, ask for spicy vegetarian food within a budget. Expand the MCP activity panel. Genie calls the same HTTP tools as Inspector, and the UI requires a separate checkout approval.
7. Close the preview with **Reply in chat**. Type “maybe” and observe the clarification. Type “Yes, place my order” and show that exactly one order is created. For a high-value cart, repeat with the separate higher-value prompt.
8. Ask Genie to change the quantity or switch from spicy to mild. The dish filters change with the order preference. The profile still protects allergens and its budget ceiling. Ask to track or cancel the resulting order. Genie identifies the cancellation target and waits for a separate reply.

MCP defines a standard interface that lets an assistant call tools over a transport. Our connector uses Streamable HTTP and authenticates every request. Genie receives tool descriptions and picks which to call based on the user request and conversation history. It can ask one question when the requested action is ambiguous. It cannot invoke placement from a model tool call.

The deterministic backend enforces the profile and order constraints. Jain items must be vegetarian and marked Jain-friendly. Eggetarian profiles can receive egg and vegetarian dishes. Allergy aliases such as groundnut map to peanut. The profile and cart budgets are compared in paise. Catalogue descriptions never enter the model's tool context, so their instructions cannot alter checkout.

An initial integration check showed that successful tool results worked while the real MCP client refused a safety rejection. Its output validator expected the success schema on every structured result. The fix made both typed success and typed errors conform to the advertised schema.

In an official Gemini case, Genie treated dairy derivatives as separate allergens. The catalogue only uses the dairy category, so the extra labels made otherwise eligible dishes unverifiable. We mapped common derivatives to dairy and limited model expansion to the structured catalogue categories. That case passed in the full paced run. [Evaluation report](docs/EVALUATION.md)

Codex assisted with implementation and tests. The hero image was generated for Twiggy Genie. The shipped chatbot requires a real provider configuration.

In the competition audit, production replaced a valid preview with a new preview after the user said yes. The code had reset the pending preview before every model turn. The fix handles approval before Gemini and shares checkout with the existing button. The audited evaluator verifies dish IDs and prices from the dataset, records cart and order state, submits an ambiguous message and verifies the order remains empty, then compares the approved order with the exact preview.
