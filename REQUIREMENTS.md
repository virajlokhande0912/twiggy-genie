# Acceptance checklist

- [x] Official 120 restaurants, 3,000 dishes, six cities and 40 intents validated
- [x] Official catalogue seeded in local and hosted PostgreSQL
- [x] M1 signup, login, logout, sessions, owned profiles, coordinates, diet, allergens, default budget and evaluator bearer
- [x] M2 catalogue, menus, filters, pagination, INR paise, availability, overnight IST and ETA
- [x] M2 cart add, quantity, remove, replace, clear, totals, version, atomic guardrails
- [x] M2 checkout preview, place, history, track and cancellation
- [x] M3 discover and call eight exact MCP tools over authenticated Streamable HTTP
- [x] M3 typed tool schemas, structured outputs, machine-readable failures, origin checking and MCP Inspector verification
- [x] M4 provider-backed streaming, real MCP transport, conversation history, clarification, editing, tracking and recovery
- [x] M4 explicit approval UI, separate high-value acknowledgement, expiring exact-cart confirmations
- [x] M5 deterministic diet, allergy aliases, unknown metadata, budget, revalidation and injection protections
- [x] M5 ownership, stale/replay/expiry/concurrency guards and adversarial catalogue tests
- [x] M6 real official intent evaluations, state-derived assertions and JSON/Markdown metrics
- [x] Simulated order timestamps, durable progression, accelerated demo and cancellation policy
- [x] Responsive signup, onboarding, profile, chat, catalogue, cart, tracking, history and integration guide
- [x] G1 actual redacted tool trace and safety checks
- [x] G2 completed-order preferences, repeat suggestions and clearing
- [x] G3 authenticated SSE and reconnect handling across tracking and chat
- [x] Unit, integration, MCP and Playwright verification
- [x] Environment, lockfile, migrations, health, limits, indexes, access controls and redacted logging
- [x] README, architecture, walkthrough, development log, screenshots, real metrics and submission URLs
- [x] Fresh public repository, genuine commits and external HTTPS verification
- [x] Bonus Hinglish ordering with the same deterministic constraints
- [x] Indian local-time meal recommendations using eligible catalogue dishes
- [ ] Voice end-to-end on a physical microphone and speaker. Browser draft/fallback tests pass
- [x] Authenticated group ordering with rotating invite links and host-only checkout
- [x] Catalogue-backed weather and mealtime suggestions with graceful weather fallback
- [x] Browser Back, Forward and refresh for workspace routes
- [x] Deduplicated in-app delivery notifications and keyboard-accessible catalogue suggestions
- [ ] Production password reset email delivery. The secure reset flow passes with controlled delivery.

The [pre-submission audit](docs/PRE-SUBMISSION.md) records the latest verification and limitations. The original post-deployment findings are in the [competition audit](docs/AUDIT.md). Detailed protocol and guardrail test cases are in the [evaluator contract audit](docs/COMPETITION-CONTRACT.md).

The later customer experience checks and remaining dependencies are in the [customer experience release report](docs/CUSTOMER-EXPERIENCE.md).
