# Twiggy Genie implementation roadmap

1. Validate the official catalogue and sample intents. Set up repeatable migrations and import.
2. Implement authentication, profile isolation, catalogue search and transactional cart edits.
3. Add deterministic guards, short-lived confirmation and durable delivery simulation.
4. Expose the same service through the official Streamable HTTP SDK and verify with an MCP client.
5. Stream a tool-calling agent with a separate user approval action.
6. Build the responsive Genie workspace, catalogue, cart, history and tracking.
7. Run the regression suite and real-provider official evaluations. Record failures.
8. Publish a fresh public repository and deploy to a PostgreSQL-backed HTTPS host. Verify the live endpoints.
9. Implement optional competition bonuses after successful deployment.

The official archive was found in Downloads after the outbound sandbox request failed. The archive has 120 restaurants, 3,000 dishes and 40 intents. The files use seven allergen labels and two operating-hour ranges, including an overnight range. The brief requires a hard default budget. Official intent 5 expects a high-value acknowledgement for ten items with a ₹400 default budget. The application will enforce the budget and require a user-authorized budget change before checkout when those expectations conflict.

Local development uses embedded PostgreSQL via PGlite because Docker was installed with its engine stopped. Hosted production uses PostgreSQL through node-postgres. Both execute the same SQL migrations. Model ID and provider credentials are supplied by configuration.

References include the [MCP transport specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) and [AI SDK tool-calling documentation](https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling).
