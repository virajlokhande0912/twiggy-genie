# Architecture

```mermaid
flowchart LR
  Browser[React web application] -->|Cookie and SSE| HTTP[Express API]
  Assistant[External MCP client] -->|Bearer and Streamable HTTP| MCP[Official MCP SDK]
  HTTP -->|Authenticated turn| Agent[Genie with Vercel AI SDK]
  Agent -->|Model generation| Gemini[Configured Gemini model]
  Agent -->|Streamable HTTP with bearer| MCP
  MCP --> Commerce[Shared commerce and safety rules]
  HTTP --> Commerce
  HTTP --> Auth[Sessions and ownership]
  MCP --> Auth
  Commerce --> DB[(PostgreSQL)]
  Auth --> DB
  Agent -->|Conversation state only| DB
```

| Relation | Responsibility |
| --- | --- |
| Restaurants and dishes | Official IDs, city, cuisine, geography, hours, prices and structured dish labels |
| Users and sessions | Credentials, delivery and safety preferences, revocable JWT sessions and evaluator expiry |
| Carts | One owner, version, ordered item IDs and quantities, stricter request constraints |
| Confirmations | Owner, exact cart/profile versions, delivery address, JSON snapshot, price, expiry and consumption |
| Orders | Unique confirmation reference, purchased snapshot, delivery schedule, current status and read state for the two notification milestones |
| Agent leases and request windows | Cross-instance per-user turn coordination and shared rate limits |
| Conversations | Owner, message history, version and pending dish selection, checkout or cancellation |
| Groups and group members | Host, fixed restaurant, version, invitation digest and expiry, and each active member’s contribution |
| Password resets | One expiring token digest per account |

Registered passwords are protected with bcrypt. JWT issuer, audience, algorithm, expiry, user and session identifiers are verified, followed by a live session lookup. Business endpoints derive ownership from verified credentials. REST, MCP and SSE share authorization and commerce logic. The normal web session token is in an HTTP-only cookie. The evaluator route explicitly returns a two-hour bearer token for a newly created test account.

The SDK handles MCP negotiation and validation with stateless Streamable HTTP. The endpoint runs over authenticated POST with JSON responses. An authenticated standalone GET returns 405. It validates incoming browser Origin headers against the configured app origin. There are eight required tool names and five supporting tools. Allowlisted tool results contain structured catalogue facts. Restaurant descriptions stay in the dataset and database and are excluded from MCP results.

The browser sends chat turns to `POST /api/chat`. The authenticated SSE response emits real tool events, catalogue discoveries, cart snapshots and errors as they happen. The agent collects model prose before sending the completed reply. The chat activity view shows the action and outcome. The MCP guide offers names and timing from the latest turn. Neither UI activity view exposes raw arguments or results.

Recognized cuisine and preference requests can go straight to a read-only MCP search with the user’s explicit filters. A new discovery request supersedes an outstanding review without changing its cart items. For a named dish with an explicit serving count, Genie checks the total budget, searches real eligible dishes, and applies the requested count to an empty cart at its observed version. It stops when an exact match or a named variant is unavailable. A plain dish request first checks eligibility so the agent can explain an unavailable or allergy-conflicting dish without depending on the model. Model-backed turns stop asking Gemini for more prose once MCP has successfully prepared a preview. Both paths lead to the same explicit approval gates.

```mermaid
stateDiagram-v2
  [*] --> Discovery
  Discovery --> ChoosingDishes: dish or quantity needs clarification
  ChoosingDishes --> CartEditing: explicit dish choices
  Discovery --> CartEditing
  Discovery --> Tracking
  Tracking --> AwaitingCancellation: identify the owned order
  AwaitingCancellation --> Tracking: current approval
  CartEditing --> Preview
  Preview --> AwaitingApproval
  AwaitingApproval --> HighValueApproval: total above INR 2000
  AwaitingApproval --> Placement: explicit approval
  HighValueApproval --> Placement: second explicit approval
  Placement --> Tracking
  AwaitingApproval --> AwaitingApproval: ambiguous reply
  AwaitingApproval --> CartEditing: explicit cart change
  AwaitingApproval --> Discovery: decline
  HighValueApproval --> CartEditing: explicit cart change
```

The model can discover, edit and preview. A deterministic handler reads the current authenticated reply before invoking Gemini. A pending dish selection records the requested quantity and cart version separately from purchase or cancellation approval. A version check prevents an old answer from changing a cart edited elsewhere. Explicit multi-item choices are resolved against MCP menu results and written in one validated cart operation. Declines and edits revoke the existing preview through MCP. Typed approval and the approval button share the same placement tool. Cancellation requires a current approval for the resolved order.

Order creation locks the user and confirmation in a transaction, checks cart version, profile version, address, expiry and the pricing snapshot, revalidates eligibility, consumes the confirmation and clears the cart. A unique order confirmation prevents duplicate placement. High-value checkout first issues a challenge on that same confirmation record. A distinct approval presents the challenge and acknowledgement in a separate request. External clients must obtain real human consent.

Profile restrictions are combined with the cart at validation time. A current user instruction can revise temporary spice, ETA and budget preferences, up to the profile budget. Profile diet and allergens continue to apply through REST and MCP. Agent tools see allowlisted fields and cannot loosen the explicit user revisions or execute destructive checkout actions independently.

Group membership is authenticated. Members edit their own contributions under a group row lock. Absolute quantity updates and host review use the shared version. The browser polls the active group about every 3.5 seconds. Leaving before review clears the member’s items and marks their membership inactive. Host review stages the group in the host’s empty checkout cart. Preview and placement recheck the group contents and current participant restrictions, including the usual confirmation and high-value rules.

Password recovery emails use an expiring fragment token. The database stores its digest and consumes it while replacing the password and revoking sessions in the same transaction. Delivery requires a configured Resend sender.

The delivery simulator stores a schedule at placement using catalogue preparation times and the estimated travel time. Tracking and history advance the status based on elapsed time, including after a restart. Cancellation is available until dispatch. `GET /api/live` rechecks authentication, polls about every 2.5 seconds, and emits the user's changed cart and order snapshots or a heartbeat. Each stream is bounded to about 50 seconds and the browser reconnects for a fresh snapshot. Only preparation completion and dispatch create in-app notifications. Read status is persisted against the order. The cart's Safety Shield uses the loaded profile while it waits for a current cart snapshot.

SQL migrations are shared across local embedded PostgreSQL and hosted PostgreSQL. Row locks serialize an individual user's checkout and edits. Ratings are converted explicitly and monetary math uses integer paise. In Vercel, React assets come from the CDN and the function calls the same-origin HTTPS MCP endpoint. Supabase data lives in the private `twiggy` schema. The runtime sets the search path inside a PostgreSQL transaction for compatibility with transaction poolers. Apply migrations with a schema-management role before deployment. The Vercel relay starts with an already migrated database.
