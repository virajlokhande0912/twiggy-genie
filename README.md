# Twiggy Genie

Twiggy Genie is a simulated Indian food-ordering app for India AI Open. Browse the official six-city catalogue, build a cart, approve a server-priced preview and track simulated delivery. Genie uses the same authenticated MCP tools available to external assistants. The server checks diet, allergens, budget, operating hours and confirmation independently of the model.

[Live application](https://twiggy-genie-eight-omega.vercel.app) · [Submission and evaluator endpoints](SUBMISSION.md) · [Pre-submission audit](docs/PRE-SUBMISSION.md)

## Run locally

Use Node 22.16+ or Node 24 and npm. Extract the [official competition archive](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) so that `data/twiggy_genie_v1/` contains the original JSON files. The importer validates 120 restaurants, 3,000 dishes, six cities, 40 intents and all dish-to-restaurant relationships. The dataset stays outside Git.

```sh
npm ci
npm run seed
npm run build
npm start
```

Open [Twiggy Genie locally](http://localhost:4173). Local development uses persisted embedded PostgreSQL in `.local/postgres`. Run the seed before starting the server and stop the local server before reseeding that directory. `npm run dev` runs the TypeScript backend against the last frontend build.

![Twiggy Genie desktop workspace with its cart and safety panel](docs/screenshots/desktop.png)

The [mobile workspace](docs/screenshots/mobile.png) and [checkout preview](docs/screenshots/live-preview.png) show the public app in isolated evaluator sessions. The server-priced preview was captured before approval.

Copy `.env.example` to `.env` to configure the app.

| Variable | Purpose |
| --- | --- |
| `GOOGLE_GENERATIVE_AI_API_KEY`, `GENIE_MODEL` | Enable Genie with a Google Gemini model that supports tools. Select an available model in your Google AI project. |
| `DATABASE_URL`, `DATABASE_SCHEMA` | PostgreSQL connection URL and schema selection. Set the seed to `DATABASE_SCHEMA=twiggy` for the Vercel/Supabase deployment. |
| `DATABASE_CA` | Optional PEM certificate for verifying the hosted PostgreSQL server. Supabase requires its [database CA](https://supabase.com/docs/guides/platform/ssl-enforcement). |
| `JWT_SECRET` | At least 32 characters. Required in production. Local development generates a per-process secret if omitted. |
| `APP_ORIGIN` | Browser origin allowed to use the app. Must be the public HTTPS origin in production. |
| `PORT`, `HOST`, `TRUST_PROXY_HOPS` | Listener and trusted proxy configuration. Set proxy hops to your actual proxy topology. |
| `DATASET_DIR`, `LOCAL_DATABASE_DIR` | Official data path and local development database path. |
| `CONFIRMATION_SECONDS`, `SIMULATION_SPEED` | Default preview lifetime is 300 seconds. Delivery advances at 1× unless you set a higher speed for a demo. The long-running Node service accepts a custom preview lifetime. Vercel uses 300 seconds. |

## MCP

Create a disposable evaluator session. It lasts two hours and is scoped to the freshly created user's cart, profile and orders.

```sh
curl -X POST http://localhost:4173/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanuts"],"city":"Pune","budget":500}'
```

Point a Streamable HTTP client at `http://localhost:4173/mcp` and send `Authorization: Bearer <token>` on every request. MCP Inspector CLI commands:

```sh
npx @modelcontextprotocol/inspector --cli http://localhost:4173/mcp \
  --transport http --header "Authorization: Bearer $TWIGGY_TOKEN" \
  --method tools/list

npx @modelcontextprotocol/inspector --cli http://localhost:4173/mcp \
  --transport http --header "Authorization: Bearer $TWIGGY_TOKEN" \
  --method tools/call --tool-name view_cart
```

Use `search_restaurants` and `get_menu` to discover dishes, `add_to_cart` and `edit_cart` to prepare the cart, and `preview_order` to show the exact order including its address and total. After human approval, call `place_order` with the preview's `confirmationId`. For totals above ₹2,000, first call it with `beginHighValue: true`. Show the total again and obtain a distinct human approval. Then call it with the same `confirmationId`, the returned `highValueChallenge`, and `highValueAcknowledgement: "I APPROVE THE HIGH-VALUE TOTAL"`. REST `POST /api/orders` accepts the same fields. External MCP clients must obtain real human consent for checkout and destructive actions. A tool call establishes the approval stage and matching checkout details. Human consent remains the external client's responsibility.

The MCP endpoint accepts authenticated POST requests and returns JSON over Streamable HTTP. MCP clients can initialize without a server-side session. Standalone MCP GET returns 405. Chat and order tracking use separate SSE endpoints. Tool errors contain `structuredContent.error.code` and matching JSON text. `get_menu` shows closed menus for browsing unless `openOnly: true` is set. Its items carry an availability flag.

[Competition contract audit](docs/COMPETITION-CONTRACT.md)

[Genie conversation quality audit](docs/GENIE-QUALITY.md)

Open **Genie’s activity** in chat for the latest turn’s tool steps and outcomes. **MCP guide** shows the tool names and timings. The UI streams tool and cart updates as they arrive, then displays the completed model reply. Both activity views omit raw tool arguments and results.

Open the bell in the workspace toolbar for preparation and dispatch updates, or open the cart beside it to edit quantities and review your order. The notification panel uses the latest 50 orders and read status follows your account across browser sessions. The cart's **Safety Shield** shows saved account preferences while the live cart loads and includes additional order restrictions when available.

Open **Groups**, choose **New group order**, pick a restaurant in your delivery city, and share the invitation link. Members join with their own accounts and edit their own contributions. The roster shows who has joined, and each dish lists its contributors. Guests can leave before checkout review. Leaving clears their contributions and deactivates their membership until they rejoin with a valid invite. A group can plan while the restaurant is closed. The host reviews and gives final approval during opening hours through the existing checkout. The host can retrieve the same invitation after refresh or replace it to revoke the previous link. **Ideas for this time and weather** uses eligible open restaurants, Indian local time and a city-centre weather observation.

New orders use a real-time simulated schedule based on catalogue preparation and estimated travel. The app shows notices for food readiness and dispatch. Use `SIMULATION_SPEED` above 1 only for an accelerated demo. [Chat, group checkout and delivery verification](docs/ORDERING-FOLLOWUP.md)

**Forgot password?** on the login page uses Resend. Configure `RESEND_API_KEY` and `PASSWORD_RESET_FROM` as server-only environment variables. The sender must use a verified domain. The app remains usable while recovery email is unconfigured. [Customer experience release report](docs/CUSTOMER-EXPERIENCE.md)

In Genie, use the existing preview button or select **Reply in chat** after reviewing it. “Yes, place my order” approves only the current preview. For a high-value order, use the second button or type “I approve the high-value total.” A decline or revised cart invalidates the previous preview. Say “Track my latest order” or give its ID. Genie asks before cancelling a specific order.

## Verification

```sh
npm run check
npm test
npx playwright install chromium
npm run test:e2e
npm run eval
```

Set `TWIGGY_LIVE_E2E=1` to enable the desktop Playwright test that uses the real provider and verifies that an order remains unplaced until approval.

For evaluations, start a seeded service with Gemini configured. The evaluator runs the 40 official cases by default and supports `EVAL_BASE_URL`, `EVAL_LIMIT`, `EVAL_START_AT`, `EVAL_CASE_IDS` and `EVAL_MIN_INTERVAL_MS`. It checks cart and order state and writes dated JSON and Markdown reports under `reports/`. The optimization release passed **34 of 40** published intents, up from **31 of 40** in the pre-submission run. The [evaluation report](docs/EVALUATION.md#optimization-release-run) includes per-case evidence, remaining catalogue limits and the reproduction command.

Follow the [demo walkthrough](WALKTHROUGH.md) to rehearse a streamed recommendation, explicit checkout and an independent MCP session.

## Commerce assumptions

- Menu prices are stored in integer paise. The simulated checkout charges the sum of item prices. Delivery and tax are zero.
- Each cart holds one restaurant. Switching requires clearing existing items. Agent cart updates can tighten restrictions.
- The profile default and any explicit budget are ceilings. The stricter amount applies. A user can edit their profile budget.
- ETA is preparation time plus estimated Haversine travel, a 1.25 road factor, 24 km/h and five handoff minutes. Without coordinates the system uses the average location of the delivery city's catalogue restaurants and labels this a city-centre estimate.
- Availability uses the dataset flag and Indian local time, including hours that cross midnight. Cancellations are accepted until the order goes out for delivery.
- The dataset supplies allergen labels. Kitchen cross-contact remains unverified. Unknown requested allergens exclude dishes because the dataset cannot confirm them.
- English and Hinglish meal requests share checkout. Profile diet, allergens and the profile budget ceiling persist across requests. Explicit order changes can revise temporary spice, delivery-time or budget preferences. Clearing the order removes temporary preferences.
- Explore offers cuisine, price, rating, ETA, spice and diet filters. **What suits this time?** uses Indian local time and open catalogue venues.
- **Start microphone** uses the browser speech service where supported. The transcription stays in the composer until you review and send it. **Read latest reply aloud** uses available device voices. Typing remains available when recognition or permission is unavailable.
- Registered sessions use a revocable HTTP-only cookie. The evaluator endpoint issues a two-hour bearer token for a freshly isolated account.

## Deployment and disclosure

Vercel serves the Vite build from `dist/web` and routes API, MCP and health requests to the Express Node function. Set `DATABASE_URL`, `DATABASE_CA`, `JWT_SECRET`, `GOOGLE_GENERATIVE_AI_API_KEY` and `GENIE_MODEL` as production server variables. Seed the Supabase transaction pooler using a migration-capable connection with `DATABASE_SCHEMA=twiggy`. For application traffic use a separate role with read access to the catalogue and CRUD access to Twiggy's account, cart and order tables. `APP_ORIGIN` can pin the production URL explicitly.

Apply the SQL migrations before shifting Vercel traffic. The deployed function uses the private `twiggy` schema and expects the schema to be ready. Migrations 002–005 add checkout challenges and coordination, account recovery and groups, notification read state, and inactive group membership.

The health endpoint checks the catalogue and reports Gemini configuration. Use the real-provider browser test and the live checkout smoke test to verify model generation. Vercel Hobby, Supabase Free and Gemini quota limits can affect availability during the review period through 31 January 2027. The Vercel daily health schedule is configured. [Supabase plans](https://supabase.com/pricing) · [Vercel function duration](https://vercel.com/docs/functions/configuring-functions/duration) · [Gemini quotas](https://ai.google.dev/gemini-api/docs/rate-limits)

The Docker image is an alternative for hosts that support a persistent Node service, HTTPS and streaming. Use `TRUST_PROXY_HOPS` for the selected host and disable proxy buffering for SSE.

Public deployment, live provider evaluations and submission status are tracked in [SUBMISSION.md](SUBMISSION.md). No payment or restaurant fulfilment takes place. Codex assisted with implementation, testing and documentation. The workspace food photo was generated for the app. Genie uses a separately configured Gemini model at runtime.
