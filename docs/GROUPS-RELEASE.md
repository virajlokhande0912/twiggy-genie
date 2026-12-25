# Group ordering release verification

On the previous production deployment, clicking Groups changed the URL to `/#groups` and left the page blank. Chromium reported “Cannot read properties of undefined (reading 'url')”. The sidebar supplied an undefined route parameter and the in-memory invite was also undefined. The optional comparison considered the two values equal and attempted to read the missing invite. The existing creation path also required finding an open restaurant in Explore. An after-hours create attempt for an otherwise available venue returned HTTP 409. Refreshing a group lost the local copy of its invite.

The Groups landing page now has its own create flow and a city-specific restaurant picker. Group records and member contributions still use the existing database tables. Members can plan at an available restaurant outside its opening hours. The existing review and placement checks enforce opening hours and participant restrictions. The host can recover the active invite through an authenticated endpoint. New links use the stored invite digest to derive a signed token. Old links still work until their original expiry or explicit replacement. The secret itself stays on the server.

The application is still responsible for authentication, host permissions, profile restrictions, member budgets, group totals and explicit order confirmation. The existing Explore entry also remains available.

| Area | Main files |
| --- | --- |
| Sidebar and group creation, invitation retrieval, shared ordering controls | `web/main.tsx`, `web/group.tsx` |
| Authenticated discovery, invitation compatibility, after-hours planning | `server/app.ts`, `server/groups.ts` |
| Integration and desktop/mobile customer workflows | `tests/commerce.test.ts`, `tests/browser.spec.ts` |
| Customer instructions and release evidence | `README.md`, `docs/GROUPS-RELEASE.md` |

## Verification

| Check | Result |
| --- | --- |
| `npm run check` and `npm run build` | Both passed |
| `npm test` | 52 passed, 0 failed |
| `npm run test:e2e` with `TWIGGY_LIVE_E2E=1` and `TWIGGY_TEST_SIMULATION_SPEED=120` | 11 passed, 3 skipped by test configuration, 0 failed. Groups ran on desktop and mobile. Real Gemini generation was exercised. |
| Public Chromium browser workflow | Passed with independent desktop host and mobile guest sessions. The sidebar opened Groups, the host created a group, the invite survived refresh, the guest joined via the public link, and both sessions saw quantities and totals update. An authenticated guest review attempt returned HTTP 403. The host had no order before approval and exactly one simulated order after approval. The guest saw the group marked placed and had an empty private order history. |

The [public Groups page](https://twiggy-genie-eight-omega.vercel.app/#groups) was verified on Vercel deployment `dpl_2TyR6CbhfNnoUUmbUhMsqFR9L5ZR`. The release used the existing schema and catalogue. Public verification used isolated evaluator identities and browser emulation for the mobile session.
