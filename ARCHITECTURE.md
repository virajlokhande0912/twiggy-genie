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
| Orders | Unique confirmation reference, immutable purchased snapshot, timeline and arrival time |
| Agent leases and request windows | Cross-instance per-user turn coordination and shared rate limits |
| Conversations | Owner, message history, version, checkout state and pending preview |

Registered passwords are protected with bcrypt. JWT issuer, audience, algorithm, expiry, user and session identifiers are verified, followed by a live session lookup. Business endpoints derive ownership from verified credentials. REST, MCP and SSE share authorization and commerce logic. No browser code receives the signed session token.

The SDK handles MCP negotiation and validation with per-request, stateless Streamable HTTP. The endpoint authenticates every request and validates any browser Origin header using the configured app origin. Tool output includes allowlisted structured catalogue fields. Restaurant descriptions are kept in the database for catalogue details and excluded from MCP results. Tool traces show summaries without addresses or tokens.

```mermaid
stateDiagram-v2
  [*] --> Discovery
  Discovery --> CartEditing
  Discovery --> Tracking
  CartEditing --> Preview
  Preview --> AwaitingApproval
  AwaitingApproval --> HighValueApproval: total above INR 2000
  AwaitingApproval --> Placement: explicit approval
  HighValueApproval --> Placement: second explicit approval
  Placement --> Tracking
  AwaitingApproval --> Discovery: new chat turn
  HighValueApproval --> Discovery: new chat turn
```

The model can discover, edit and preview. A deterministic handler reads the current authenticated reply before invoking Gemini. Pending actions survive ambiguous replies and history restoration. Negatives and edits expire the checkout preview. Typed approval and the approval button share the same MCP placement path. Cancellation requires a current approval for the resolved order.

Order creation locks the user and confirmation in a transaction, checks cart version, profile version, address, expiry and the pricing snapshot, revalidates eligibility, consumes the confirmation and clears the cart. A unique order confirmation prevents duplicate placement. High-value checkout first issues a challenge on that same confirmation record. A distinct approval presents the challenge and acknowledgement in a separate request. External clients must obtain real human consent.

Profile restrictions are combined with the cart at validation time. A current user instruction can revise temporary spice, ETA and budget preferences, up to the profile budget. Profile diet and allergens continue to apply through REST and MCP. Agent tools see allowlisted fields and cannot loosen the explicit user revisions or execute destructive checkout actions independently.

The delivery simulator calculates a durable schedule at placement. Tracking and history advance the persisted status to the appropriate state based on elapsed time, including after a restart. The SSE endpoint publishes the authenticated user's cart and order view, sends keepalives, and lets the browser reconnect. Closed or cancelled orders cannot shortcut the cancellation policy.

SQL migrations are shared across local embedded PostgreSQL and hosted PostgreSQL. Row locks serialize an individual user's checkout and edits. Ratings are converted explicitly and monetary math uses integer paise. In Vercel, the function calls the same-origin HTTPS MCP endpoint and the React assets are served by the CDN. Supabase data lives in the private `twiggy` schema. Hosted queries set the schema inside the PostgreSQL transaction, which works with transaction poolers.
