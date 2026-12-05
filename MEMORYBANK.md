# Project Memory Bank (`MEMORYBANK.md`)

> **Application:** Web3 Decentralized E-Ticketing Platform (AuthenTix)  
> **Current Phase:** Phase 2 — Backend API & Event Listener (`backend/`)  
> **Last Updated:** 2026-12-01

---

## 🎯 Current Status / Active Task

- **Audit findings:** all must-fix items (AUDIT-01 to AUDIT-08) are fixed, plus AUDIT-10 and AUDIT-16 (2026-12-05, branch `claude/project-thread-meebue`). The contract changed (AUDIT-02, AUDIT-10): **redeploy `EventTicketNFT` and update `CONTRACT_ADDRESS` / `CONTRACT_DEPLOYMENT_BLOCK`** before the next real use. Open: AUDIT-09, 11 to 15 (15 partly), 17. See **🔍 Audit Findings** below.
- **Focus:** Phase 2 - Backend API (`backend/`) — **IN PROGRESS**
- **Status:** TASK-BE-01 through TASK-BE-15 completed (Server Setup, Database Models, Authentication, IPFS Metadata Upload, Event Management API, Ticket Purchase & Relayer Minting, Ticket Resale API & User Ticket Lifecycle, Dynamic QR Verification Engine, Blockchain Event Listener & Recovery Engine, Rate Limiting & Security Hardening via `app.ts` middleware, Event Location Field, Ticket Ownership History API, Organizer Analytics API, Admin Monitoring API, Primary Purchase Payment). 462 backend tests passing across 41 suites; 15 contract tests; local-chain E2E 6/6.
- **Next Focus:** Wire frontend pages to the backend API (replace `lib/mockData.ts`, send the JWT; the purchase modal must pay `payeeWallet` first, see TASK-BE-15 gaps), then TASK-DO-01..03. Open backend items: "should fix" audit items (AUDIT-09, 11 to 15, 17), contract redeploy, mint race (see "Known Gaps" below).

---

## ✅ What Has Been Done

- [x] **PRD Analysis & Task Decomposition:** Parsed `PRD ChatGPT.md` requirements and mapped architecture (Hybrid Web2 + Web3 on Optimism Sepolia).
- [x] **Project Roadmap Creation:** Generated `TODO.md` breaking down system into 4 distinct phases (Blockchain, Backend API & Listener, Frontend Next.js App, DevOps & E2E).
- [x] **Architecture Alignment:** Bottom-Up execution strategy starting with Phase 1 (Smart Contracts).
- [x] **Hardhat & TypeScript Environment Setup:** Configured `contracts/package.json`, `tsconfig.json`, and `contracts/hardhat.config.ts` (`evmVersion: "cancun"`) targeting Optimism Sepolia testnet (Chain ID `11155420`).
- [x] **Smart Contract Implementation (`EventTicketNFT.sol`):**
  - Built ERC-721 token with OpenZeppelin `ERC721URIStorage`, `AccessControl`, `Pausable`, and `ReentrancyGuard`.
  - Roles: `DEFAULT_ADMIN_ROLE`, `ORGANIZER_ROLE`, `MINTER_ROLE`.
  - Core methods: `createEvent`, `mintTicket`, `createListing`, `cancelListing`, `buyResoldTicket`, `markUsed`, `pause`, `unpause`.
  - On-chain Events: `EventCreated`, `TicketMinted`, `TicketTransferred`, `TicketUsed`, `ListingCreated`, `ListingSold`, `ListingCancelled`.
- [x] **Unit Testing Suite (`contracts/test/EventTicketNFT.test.ts`):** Complete Chai + Hardhat tests covering deployment, role checks, event creation, ticket minting, resale caps enforcement, entry verification, and emergency pause.
- [x] **Deployment Script (`contracts/scripts/deploy.ts`):** Automated deployment script for Optimism Sepolia exporting contract addresses and deployment JSON metadata.
- [x] **Verification:** Executed `npx hardhat test` — **All 13 tests PASSED**.
- [x] **TASK-BE-01: Backend Architecture & Server Setup:** Express 4 + TypeScript 5 + Mongoose 8 scaffold. Zod env validation, global error handler, response helpers (`sendSuccess`/`sendError`), MongoDB connection with single retry, `app.ts`/`server.ts` separation for testability, health endpoint, feature router stubs (`/api/auth`, `/api/events`, `/api/tickets`). 16 tests passing.
- [x] **TASK-BE-02: Database Models & Schemas:** 5 Mongoose models (`User`, `Event`, `Ticket`, `Transaction`, `SyncState`) with validation, unique constraints, indexes, and type-safe interfaces aligned with PRD Section 10. `mongodb-memory-server` test infrastructure. 32 model tests (48 total).
- [x] **TASK-BE-03: Authentication & Thirdweb Embedded Wallet Integration:** `POST /api/auth/login` verifying a client-signed payload via `verifySignature` from `thirdweb/auth` (handles both EOA and smart-account wallets). The signed message is domain-bound — it carries `domain` and `statement` fields checked against `AUTH_DOMAIN` and `LOGIN_STATEMENT`, so a signature harvested by another site cannot be replayed here. On first signup the claimed email is verified against Thirdweb via `getUser` before the `User` is created, closing an email-squatting hole; returning logins skip that call and stay network-free. Users are always seeded as `buyer`, with duplicate-key handling (concurrent same-wallet signup resolves idempotently; an email already tied to another wallet returns 409). Issues a 7-day JWT. Ships `authenticateJWT` and variadic `authorizeRole(...)`, the latter re-reading the stored role for organizer/admin gates so a demotion takes effect immediately. 105 tests. Known gap: login replay within the 5-minute payload window is still open until TASK-BE-08 builds the nonce store required by SR-05/SR-06.
- [x] **Security hardening (from BE-03 review):** global error handler no longer echoes internal error text to clients, `JWT_SECRET` requires 32+ characters, all login payload fields are length-bounded, and the Jest suite runs serially so `npm test` is green by default.
- [x] **TASK-FE-01 to TASK-FE-09: Next.js 14 Frontend UI Suite Completed:** Scaffolded Next.js 14 App Router application in `frontend/` with Tailwind CSS obsidian dark theme, Framer Motion animations, Lucide React icons, and presentation mock data layer. Built Navbar & Footer shell, Buyer Portal (Homepage, Event Explorer, Event Detail view, Purchase Modal, My Tickets gallery, Ticket Provenance detail, Dynamic 30s QR Code Modal), Organizer Studio (4-step Event Creation Wizard with Pinata IPFS preview, Analytics Dashboard, Mobile Ticket Verification Scanner with camera viewfinder simulation), and Admin System Health Dashboard. `npm run build` passing cleanly with 0 errors across 9 static/dynamic routes.
- [x] **TASK-BE-06: Ticket Purchase & Blockchain Relayer Service:** Implemented `POST /api/tickets/purchase` endpoint and relayer minting pipeline. Includes atomic quota reservation with optimistic locking (`findOneAndUpdate` on `remainingQuota > 0`), auto-incrementing sequential ticket IDs (`Counter` model), ticket metadata generation & Pinata IPFS upload, relayer transaction execution (`mintTicket`) via Ethers.js v6 on Optimism Sepolia, up to 3 automatic mint retries with exponential backoff on transient RPC errors, permanent failure handling flagging `isPendingMint: true` / `PENDING_MINT` transaction log with admin alerts. 267 backend tests passing.
- [x] **TASK-BE-07: Ticket Resale API & User Ticket Lifecycle:** Implemented 5 resale and ticket management endpoints: `GET /api/tickets/my` (catalog with `all|active|resale|used` filters), `POST /api/tickets/resell` (anti-scalping price cap verification $\le$ `maxResalePrice`, deadline check, on-chain receipt verification for `ListingCreated`, atomic listing update), `DELETE /api/tickets/resell/:tokenId` (on-chain `ListingCancelled` verification, listing rollback), `POST /api/tickets/resell/purchase` (on-chain `ListingSold` verification, buyer ownership transfer, `resell` transaction audit log), and `GET /api/tickets/resale` (public marketplace catalog with price sorting and event filter). 303 backend tests passing across 31 suites.
- [x] **TASK-BE-08: Dynamic QR & Verification Engine:** Implemented `POST /api/tickets/verify` (`authenticateJWT` + `authorizeRole('organizer','admin')` — the JWT authenticates the scanning gate staff, the signature inside the body authenticates the ticket holder). Verification pipeline runs cheap-to-expensive: timestamp window check (rejects an expired QR and, since the FR-07 payload carries no `issuedAt`, also rejects an `expiresAt` signed further than 30s+skew into the future — the only way to enforce freshness without an issuance timestamp) → nonce consumption → wallet signature check (`serializeQrPayload`, same fixed-key-order pattern as `serializeLoginPayload`) → MongoDB `isUsed` fast-path guard → an optimistic-lock `findOneAndUpdate` that claims the ticket before spending gas (blocks concurrent double-scans) → on-chain `ownerOf` check (authoritative over MongoDB's cached `ownerWallet`, so an unindexed resale still verifies) → relayer `markUsed(tokenId)` write with 3x retry. Any failure after the optimistic lock rolls it back so the ticket stays scannable; an exhausted-retry redemption logs a `FAILED` `Transaction` row and an `[ADMIN_ALERT_MARK_USED_FAILED]` console alert, mirroring the existing `PENDING_MINT` pattern. `markUsedOnChain` treats the contract's own `"Ticket already used"` revert as an idempotent success (a legitimate outcome when a retry's transaction actually lands after the caller had already timed out), rather than a failure.
  - **Shared nonce store:** new `UsedNonce` model (`backend/src/shared/models/nonce.model.ts`, unique `{scope, nonce}` index + TTL cleanup on `expiresAt`) and `consumeNonce()` service, scoped `'login' | 'qr-verify'` so one store serves both flows.
  - **Closed a TASK-BE-03 gap:** `auth.service.ts`'s `login()` validated payload expiry/domain/statement/signature but never persisted the SIWE `nonce`, so a captured login payload was replayable until its 5-minute expiry. `login()` now calls `consumeNonce({ scope: 'login', ... })` right before the signature check, closing PRD SR-05/SR-06 for both flows with one store.
  - `Transaction.type` enum gained `'redeem'`. `BlockchainService` gained `ownerOfOnChain` (read) and `markUsedOnChain` (write, idempotent on-chain-already-used detection); `EVENT_TICKET_NFT_ABI` gained `markUsed` and the two-arg `TicketUsed(tokenId, eventId)` event (the deployed contract's real signature, which differs from the PRD's simplified single-arg prose).
  - 336 backend tests passing across 34 suites (up from 303/31).
- [x] **TASK-BE-09: Blockchain Event Listener & Recovery Engine:** Implemented a standalone background process (`src/features/listener/`, run via `npm run listener`) independent from the Express API. `ListenerService` connects to Optimism Sepolia (WebSocket preferred via `WS_RPC_URL`, HTTP `JsonRpcProvider` fallback), and on startup replays all historical `TicketMinted`/`TicketTransferred`/`TicketUsed` logs from the persisted `SyncState.lastProcessedBlock` checkpoint (or `CONTRACT_DEPLOYMENT_BLOCK` on a fresh database) up to the current chain head, in `LISTENER_BATCH_SIZE`-sized block ranges, sorted chronologically by `(blockNumber, logIndex)`. The checkpoint only advances after a batch fully succeeds, so a crash mid-batch safely retries that range on restart — all three handlers (`ticketMinted`, `ticketTransferred`, `ticketUsed`) are idempotent (keyed off `mintTxHash` / `Transaction.txHash` / existing `isUsed` state) to make replay safe. After catch-up, it subscribes to the same three events live via `contract.on(...)`, throttling `SyncState` writes to once per 30s while never regressing the checkpoint. `TicketTransferred` handling is interoperable with the BE-07 resale API: a transfer whose `txHash` already has a `type: 'resell'` Transaction (written synchronously by `POST /api/tickets/resell/purchase`) is recognized as already-synchronized and skipped rather than overwritten with `type: 'transfer'`. Added `'redeem'` to `Transaction.type` and `TicketUsed` to `EVENT_TICKET_NFT_ABI` (both previously absent since no code needed them yet). New env vars: `WS_RPC_URL` (optional), `CONTRACT_DEPLOYMENT_BLOCK` (required), `LISTENER_BATCH_SIZE`, `LISTENER_CHECKPOINT_INTERVAL`. Operational runbook at `backend/README-LISTENER.md`. 334 backend tests passing across 35 suites (58 new tests added for this task, plus a `multer` dependency gap fixed via `npm install` that was blocking 6 pre-existing suites from running at all).

- [x] **TASK-BE-10: Rate Limiting & Security Hardening (PR #13):** Global `express-rate-limit` (100 req/min/IP, `limit` option, standard `RateLimit-*` headers, JSON error body) mounted after Helmet/CORS/`express.json()`. Review fixes: import hoisted to top of `app.ts`, deprecated `max` renamed to `limit`. Note: `trust proxy` is NOT set; behind a reverse proxy/Docker ingress add `app.set('trust proxy', 1)` or all clients share one IP and one limit.
- [x] **TASK-BE-09 review fixes (PR #12 follow-up):** (1) fresh DB catch-up now starts AT `CONTRACT_DEPLOYMENT_BLOCK` (previously skipped it); (2) catch-up runs a second time after subscribing, closing the gap for blocks mined during the first pass; (3) the live checkpoint is held below the lowest failed block and written with `$max`, so a restart retries failed events and the checkpoint never moves backwards; (4) removed a duplicate `TicketUsed` ABI line left by the BE-08 overlap.
- [x] **Local-chain E2E suite (branch `feature/e2e-local-chain`):** `npm run test:e2e` in `backend/` (config `backend/e2e/jest.e2e.config.js`, separate from `npm test`). Spawns a Hardhat node (port 8546, `contracts/` artifacts must be compiled), deploys `EventTicketNFT`, uses in-memory MongoDB, real Express app + `ListenerService`; only Pinata (`@/shared/utils/ipfs`) is mocked and JWTs are minted directly. Covers: event create -> on-chain register, purchase (no double quota decrement), resale list+buy, QR verify -> `markUsed`, and listener stop/restart recovery (only missing blocks queried, checkpoint = head). 6/6 passing.
  - **Bug found & fixed (listener):** live `contract.on` callbacks receive a `ContractEventPayload` (the log is at `payload.log`), not an `EventLog`. The listener read `transactionHash`/`blockNumber` from the wrong object, so live events had an undefined `txHash` ("txHash required" on transfers, double quota decrement on mints). Mocked unit tests hid this because their fakes used the wrong shape; fakes now pass `{ log }`.
  - **Bug found & fixed (listener):** `stop()` on the HTTP provider surfaced an unhandled "cancelled request (eth_newFilter)" from `destroy()`. It now calls `provider.removeAllListeners()`, waits 100ms, and wraps `destroy()` in try/catch.
  - **Test gotchas:** `provider.getBlockNumber()` is cached by ethers after `tx.wait()`; use raw `eth_blockNumber` for chain-head asserts. `POST /api/tickets/resell` returns 200 (not 201). Backend tests need a local `.env` (gitignored; copy values from `.env.example` with `JWT_SECRET` >= 32 chars) or env suites exit with "Missing or invalid environment variables".
- [x] **TASK-FE-02: Thirdweb In-App Wallet Login:** `thirdweb` 5.122 in `frontend/`. Navbar's fake wallet and role-preview switcher replaced by `WalletButton` (Thirdweb `ConnectButton`, email + Google in-app wallet, Optimism Sepolia) plus a real role badge. `AuthProvider` (wraps `ThirdwebProvider` in `layout.tsx`, exposes `useAuth()`) reuses a stored JWT if it is unexpired and matches the connected address; otherwise it signs the backend login payload (`src/lib/auth/loginPayload.ts` mirrors `serializeLoginPayload` key order; `name` = email local part) and calls `POST /api/auth/login`. JWT lives in `localStorage['authentix.jwt']`; on any login error the token is cleared, the wallet disconnected and the backend message shown. Env: `NEXT_PUBLIC_THIRDWEB_CLIENT_ID`, `NEXT_PUBLIC_API_URL` (see `frontend/.env.example`); backend `AUTH_DOMAIN` must equal the frontend host (e.g. `localhost:3000`). Frontend unit tests: `npm test` (Node built-in runner with `--experimental-strip-types`; files in `src/lib/auth/` use relative `.ts` imports). Build gotcha: `ConnectButton` pulls `@coinbase/cdp-sdk`, whose optional `@x402/*` peers Turbopack cannot resolve — aliased to `src/lib/optionalPeerStub.js` in `next.config.ts` (Turbopack only). Pages still use mock data. Open follow-ups for API wiring: read the JWT via `useAuth().session?.token` (never `loadToken()` — a token can outlive a failed Thirdweb auto-connect); session expiry is only re-checked on wallet change (add a timer); in-app wallet login needs a secure context (`localhost` or HTTPS — a phone demo over `http://<LAN-IP>` fails); real sign-in (incl. Google `getUserEmail`) not yet verified with a live client ID.
- [x] **TASK-BE-11: Event Location Field (branch `feature/be-11-event-location`):** Added required, trimmed `location` to the `Event` model (`backend/src/shared/models/event.model.ts`), validated it (`2-200` trimmed chars) in `createEventBodySchema` (`backend/src/features/events/events.schema.ts`), included `{ trait_type: 'Location', value: input.location }` in ERC-721 metadata attributes (`backend/src/features/events/event.metadata.ts`), forwarded it through `createEventService` and `getEventsService` search (`$or` on `name`, `description`, `location`), and returned it from `GET /api/events` and `GET /api/events/:id`. Updated `Event.create` test fixtures across backend suites and `backend/e2e/local-chain.e2e.test.ts` (note: pre-existing MongoDB documents without `location` are not migrated; `npm run test:e2e` not run). 373 backend tests passing across 38 suites; `npm run build` (`tsc && tsc-alias`) clean.
- [x] **TASK-BE-12: Ticket Ownership History API (branch `feature/be-12-ticket-history`):** Added public `GET /api/tickets/:tokenId/history` endpoint (`tickets.routes.ts`, `tickets.controller.ts`, `tickets.service.ts`, `tickets.validation.ts`). Validates trimmed non-empty `tokenId`, returns `404` if no matching `Ticket` exists, and returns `{ tokenId, history }` sorted chronologically (`timestamp: 1, createdAt: 1`) across `SUCCESS` `Transaction` rows (`mint`, `transfer`, `resell`, `redeem`) with `txHash`, `type`, `fromWallet`, `toWallet`, `price`, and `timestamp`, excluding `FAILED`/`PENDING_MINT` entries. Updated `Transaction` schema index to `{ tokenId: 1, status: 1, timestamp: 1 }`. Added service unit tests (`tickets.service.test.ts`) and integration tests (`tickets.history.test.ts`). 379 backend tests passing across 39 suites; `npm run build` (`tsc && tsc-alias`) clean.
- [x] **TASK-BE-13: Organizer Analytics API (PR #17, branch `feature/be-13-organizer-analytics`):** `GET /api/organizer/analytics` (`authenticateJWT` + `authorizeRole('organizer','admin')`) in `backend/src/features/organizer/`. Returns `{ totals, events[], recentCheckIns[] }` for the caller's own events only (admins too, not platform-wide). Per event: `ticketsSold`, `remainingQuota`, `revenue`, `checkedIn`, `attendanceRate`; check-ins are the 10 newest `isUsed` tickets by `usedAt`, joined to their `redeem` Transaction `txHash` (`''` if not synced yet). Design calls: `ticketsSold` counts `Ticket` docs (not `totalCapacity - remainingQuota`, which can double-decrement) and `revenue = ticketsSold × ticketPrice` (expected primary revenue; not summed from mint Transactions, see gap below). Revenue is float ETH (`0.30000000000000004`), so format on the frontend. FE-07 organizer dashboard still uses its hard-coded `ORGANIZER_EVENTS`/`RECENT_CHECKINS`; wire it to this endpoint. Spec/plan in `docs/superpowers/`. 7 tests, suite 377/377.

- [x] **TASK-BE-14: Admin Monitoring API (branch `feature/be-14-admin-monitoring`, cut from `master` before BE-13/PR #17 merged):** `backend/src/features/admin/`, all routes `authenticateJWT` + `authorizeRole('admin')`. `GET /api/admin/transactions?type=&status=&page=&limit=` (newest `timestamp` first, `{ transactions, pagination }`, `limit` max 100). `GET /api/admin/sync-status` returns `{ lastProcessedBlock, lastSyncedAt, chainHead, blocksBehind, resyncFromBlock }`; an RPC failure gives `chainHead`/`blocksBehind: null` instead of an error. `POST /api/admin/sync/resync { fromBlock }` returns 202 and stores `SyncState.resyncFromBlock` (clamped up to `CONTRACT_DEPLOYMENT_BLOCK`; last request wins). **Resync design (decided):** the API never touches the checkpoint, because the running listener's `$max` checkpoint write would undo a rewind. Instead `ListenerService` runs a 30s `tick()` (unref'd `setInterval`, cleared in `stop()`, re-entry guarded): it replays `resyncFromBlock..head` via the extracted `replayRange(from, to, saveCheckpoint=false)`, clears the request only if unchanged (a newer request survives), releases `lowestFailedBlock` if covered, then runs a regular `catchUpFromLastCheckpoint()`. That periodic catch-up keeps `lastProcessedBlock`/`updatedAt` current in quiet periods (so `blocksBehind` and `lastSyncedAt` are meaningful) and re-covers failed live events without a restart. A failed replay leaves the request in place for the next tick. Nothing happens if the listener process is down. Added `BlockchainService.getBlockNumber()`. Not done: manual re-mint/refund of `PENDING_MINT` (needs AUDIT-09's `eventId` + real tx hash first); `Transaction` has no `blockNumber`, so the dashboard's Block column has no data; FE admin dashboard still on mock data. Spec/plan in `docs/superpowers/`. 18 tests (14 API, 4 tick); suite 388/388.
- [x] **TASK-BE-15: Primary Purchase Payment (branch `feature/be-15-primary-purchase-payment`, cut from `master`):** design `docs/superpowers/specs/2026-12-01-task-be-15-primary-purchase-payment-design.md`, plan in `docs/superpowers/plans/`. Buyer pays ETH straight to the organizer, backend verifies, relayer mints; no contract change, backend only.
  - `POST /api/tickets/purchase { eventId, paymentTxHash? }`: hash (`0x` + 64 hex, lowercased) required for paid events (400), ignored for free ones (free flow unchanged). Payee = organizer `User.walletAddress`; `GET /api/events/:id` now returns it as `payeeWallet` (lowercase or null).
  - New `BlockchainService.verifyPaymentOnChain({ txHash, fromWallet, toWallet, minValueWei })`: mined, `status === 1`, `from` = JWT wallet, `to` = payee, `value >= parseEther(ticketPrice)`; any mismatch 400.
  - Replay guard: right after verification the purchase's `Transaction` row is inserted as a claim (`txHash: pending_mint_<hash>`, `status: PENDING_MINT`, new unique sparse `paymentTxHash`) before quota/mint; reuse → 409. Any rejection after the claim (sold out, inactive, deadline, mint failure) keeps the row `PENDING_MINT` and logs `[ADMIN_ALERT_PAID_NOT_MINTED]`. If the mint succeeded but a later DB write failed, it logs `[ADMIN_ALERT_PAID_MINTED_UNSETTLED]` (with `mintTxHash`/`tokenId`) instead and best-effort writes the `tokenId` onto the still-`PENDING_MINT` claim row. Success updates the claim row to `SUCCESS` with the mint hash and `tokenId`.
  - Listener-first races: a duplicate `Ticket` after mint counts as success; a duplicate mint `Transaction` deletes the listener's row (no `paymentTxHash`) and retries the claim update, so the payment hash is never left unheld.
  - E2E purchase test now pays the organizer first and checks a replayed hash → 409. Result on the branch before merging master: 393/393 backend tests in 38 suites, `tsc --noEmit` clean, E2E 6/6.

### Known Gaps (found by E2E, NOT yet fixed)
- **FIXED 2026-12-05 (`$setOnInsert` for price).** Was: **Listener zeroes mint prices:** `ticketMinted.handler.ts` upserts the mint `Transaction` by `txHash` with `price: 0`, overwriting the `event.ticketPrice` written by `purchaseTicketService`. Any revenue/history built from `Transaction.price` is wrong for mints (BE-13 avoids it; BE-12 history will hit it). Fix: don't set `price` in the upsert's update (use `$setOnInsert`).
- **FIXED by AUDIT-02 (contract `_update` blocks direct transfers; needs redeploy).** Was: **Direct wallet-to-wallet transfers are invisible to the listener:** `EventTicketNFT` emits `TicketTransferred` only on mint and `buyResoldTicket`; a plain ERC721 `transferFrom` emits only the standard `Transfer`, so MongoDB keeps the old `ownerWallet`. `/api/tickets/verify` is unaffected (it reads `ownerOf` on-chain). Fix options: listen to ERC721 `Transfer`, or override `_update` in the contract to emit `TicketTransferred`.
- **Possible purchase/listener race:** both `purchaseTicketService` and the listener's mint handler decrement `remainingQuota`; the only guard is "ticket already exists with same `mintTxHash`". If the listener sees the mint before the API's `Ticket.create`, quota is decremented twice and the API's create can fail (surfacing as a failed mint). Not triggered in the E2E run (timing dependent). Prefer a single owner of the quota decrement.
- **TASK-BE-15 open items:** (1) the listener's mint upsert resets the paid mint `Transaction.price` to 0; (2) a listener re-upsert in the instant between the fallback's delete and retry can give a false 500 / `PAID_NOT_MINTED` alert (no double spend); (3) payment is accepted at 1 confirmation (any mined status-1 receipt); (4) frontend payment step not built: the purchase modal must send `ticketPrice` ETH to `payeeWallet`, then call purchase with `paymentTxHash`; (5) paid `PENDING_MINT` rows are listed by the admin API only once TASK-BE-14 merges; refund/re-mint is manual.
  - A crash between mint and settling the claim leaves a `PENDING_MINT` row with `tokenId` '0' and no alert; `Transaction` has no `eventId` (AUDIT-09). Any `PENDING_MINT` reconciliation/refund (BE-14 follow-up) must check on-chain `TicketMinted` / `Ticket` for the buyer before refunding.
  - Overpayment is accepted but only `ticketPrice` is stored as `price`; refunding an overpaid row needs the on-chain tx value.
  - Payment verification has no time/block bound: any earlier unused buyer→organizer transfer >= price can be redeemed.
  - An organizer buying their own event pays themselves (only gas).
  - Claim rows use `tokenId` '0'; BE-12 token history must filter by `status`.
  - `[ADMIN_ALERT_PAID_MINTED_UNSETTLED]` means the ticket was minted (`mintTxHash`/`tokenId` in the log) but the DB was not settled: do not refund.
- **`LISTENER_CHECKPOINT_INTERVAL` is unused:** defined in env (documented as blocks) but the service hardcodes a 30s checkpoint throttle.
- **Not covered:** WebSocket provider path, reorg handling, live Optimism Sepolia RPC. Mint handler is non-atomic (a crash between ticket upsert and quota decrement skips the decrement on retry).

---

## 🔍 Audit Findings (2026-11-16)

Whole-repo audit at commit `da46902`. Found by reading the code; nothing below is fixed yet. All 336 backend tests and 13 contract tests pass, because no test covers these cases. Each fix needs one test that fails without it. Mark an item `[x]` when it is fixed and tested.

**Order of work:**
- AUDIT-02, AUDIT-10 and AUDIT-15 change the contract. Do them together: one redeploy, then update `CONTRACT_ADDRESS`.
- AUDIT-16 first, then AUDIT-03 goes into the new shared helper (one place, not three).
- AUDIT-06 before AUDIT-05: both touch how `BlockchainService` sends transactions.
- The rest are independent.

### Must fix

- [x] **AUDIT-01 — Tickets are free and unlimited.** FIXED 2026-12-05: payment (TASK-BE-15) plus `MAX_TICKETS_PER_WALLET = 4` in `tickets.service.ts` (400). For paid events it runs after the payment claim, so a rejected buyer keeps a `PENDING_MINT` row and a `[ADMIN_ALERT_PAID_NOT_MINTED]` alert for a refund; **the frontend should check the limit before asking for payment.** Shortcut: a count, not a lock, so parallel requests from one wallet can pass together. `backend/src/features/tickets/tickets.service.ts` `purchaseTicketService`.
  - Problem: no payment step (PRD FR-04 step 2 "Payment succeeds") and no limit per wallet. A logged-in user can loop `POST /api/tickets/purchase`, take every seat for free and burn relayer gas.
  - Fix: before the quota decrement, count `Ticket` rows for `{ eventId, ownerWallet }` and reject above a small limit with 400. Payment is done (TASK-BE-15); this per-wallet limit is the remaining fix.

- [x] **AUDIT-02 — Resale price cap can be bypassed by a direct transfer.** FIXED 2026-12-05 (`_update` override, revert reason "Use marketplace"; contract test covers transferFrom, safeTransferFrom, approved operator, and the marketplace path). Needs redeploy. `contracts/src/EventTicketNFT.sol`.
  - Problem: standard ERC-721 `transferFrom` / `safeTransferFrom` are open, so a scalper takes payment off-platform and transfers the ticket, skipping `maxResalePrice` and `saleDeadline` (breaks PRD FR-06).
  - Fix (OpenZeppelin 5.6.1 is installed): override `_update(address to, uint256 tokenId, address auth)` with `require(auth == address(0), "Use marketplace"); return super._update(to, tokenId, auth);`. `_safeMint` and the internal `_transfer` used by `buyResoldTicket` pass `address(0)`; public transfers pass the caller. Add a test: direct `transferFrom` by the owner reverts; mint and `buyResoldTicket` still work.

- [x] **AUDIT-03 — Resale endpoints accept event logs from any contract.** FIXED 2026-12-05 in the AUDIT-16 helper; the mint receipt is filtered too. `backend/src/shared/services/blockchain.service.ts` L170-300 (`verifyListingCreatedOnChain`, `verifyListingCancelledOnChain`, `verifyListingSoldOnChain`).
  - Problem: logs are parsed by topic only; `log.address` is never checked. An attacker deploys a contract that emits `ListingSold(tokenId, x, attacker, price)`, sends that tx hash to `POST /api/tickets/resell/purchase`, and MongoDB makes them the owner of a listed ticket. The gate check uses on-chain `ownerOf`, so entry is safe, but the database is corrupted.
  - Fix: skip any log where `log.address.toLowerCase() !== env.CONTRACT_ADDRESS.toLowerCase()`. Test: a receipt with a matching event from another address is rejected.

- [x] **AUDIT-04 — An old sale tx hash can be sent again.** FIXED 2026-12-05: listing and resale purchase claim the hash first (409 on reuse), then update the ticket; the resale update also requires the on-chain seller to be the stored owner. If MongoDB is stale but on-chain `ownerOf` is the caller, the sale is applied from the chain (the listener skips that transfer because the claim row exists). `tickets.service.ts` `fulfillResalePurchaseService` (L311-344) and `createResaleListingService` (L228-247).
  - Problem: the ticket is updated before `Transaction.create` (unique `txHash`). A sells to B, B sells to C, C relists; B re-sends the first sale hash and MongoDB gives the ticket back to B. The duplicate-key error comes after the damage and returns 500.
  - Fix: call `Transaction.create` first; map a duplicate key (`isDuplicateKeyError` in `shared/utils/mongoErrors.ts`) to a 409; then update the ticket. If the ticket update then finds nothing, delete the Transaction row just written.

- [x] **AUDIT-05 — A retry can mint two tickets for one purchase.** FIXED 2026-12-05: `BlockchainService.sendContractTx` signs once and only re-broadcasts those same bytes; a clear node rejection (nonce too low, underpriced, no funds) is rebuilt with a fresh nonce; anything that may have reached the network throws `TxOutcomeUnknownError` (`shared/services/txOutcome.ts`) with the real hash. The receipt is polled with `getTransactionReceipt` (not `waitForTransaction`, which hung on Hardhat automine). Purchase hands the seat back, records `PENDING_MINT` under the real mint hash (paid: the claim row's `txHash` is replaced, or settled onto the listener's row if it indexed first) and logs `[ADMIN_ALERT_MINT_UNCONFIRMED]`; the listener settles it and takes the seat when the mint is indexed. A broadcast "nonce too low" after an ambiguous attempt is treated as unknown, never re-signed. Gate verification no longer wraps `markUsedOnChain` in `withRetry`; an unknown outcome keeps the ticket locked as used and logs `[ADMIN_ALERT_MARK_USED_UNCONFIRMED]` (admin unlocks if it never lands). Since nothing re-sends markUsed any more, an on-chain "Ticket already used" now means a real earlier redemption: the scan returns 409 and the ticket stays locked. A duplicate `redeem` row (listener first) is ignored instead of unlocking the ticket. A receipt timeout also makes the nonce manager re-read the node, so a dropped transaction's nonce is filled. `Transaction` gained an optional `eventId` (set on purchase rows; part of AUDIT-09), and unconfirmed mints (`PENDING_MINT` with a real `0x` hash) count toward the per-wallet limit. The `TicketTransferred` listener now applies a `resell` transfer whose API row exists but whose ticket was never updated (only if newer than the ticket's `blockNumber`); the resale API sets `blockNumber` on the ticket. Event creation no longer wraps `registerEventOnChain` in `withRetry`; an unknown outcome keeps the draft with `onChainEventId`/`onChainTxHash` and logs `[ADMIN_ALERT_EVENT_REGISTRATION_UNCONFIRMED]` (no automatic activation yet). `tickets.service.ts` L61-70 with `blockchain.service.ts` `mintTicketOnChain` (L92-104). Same shape in `events.service.ts` L75-82 with `registerEventOnChain`.
  - Problem: `withRetry` wraps "send transaction + `tx.wait(1)`". If the send works but the wait throws (RPC blip), the retry sends a second mint. Buyer gets two NFTs, MongoDB records one, and on-chain `mintedSupply` runs ahead of `remainingQuota`. For events, the retry reverts with "Event ID already exists" and the event stays `draft`.
  - Fix: retry only the send; call `tx.wait(1)` once, outside the retry. If the wait fails, the outcome is unknown: record `PENDING_MINT` with the real `tx.hash` (see AUDIT-09), do not mint again.

- [x] **AUDIT-06 — Concurrent requests collide on the relayer nonce.** FIXED 2026-12-05 with an in-process `RelayerNonceManager` (not ethers `NonceManager`, because sign-once needs the nonce before signing). Unused nonces (sign failure, insufficient funds) go to a free list and are reused first; after a clash or unknown outcome the counter re-reads the node only when no allocated nonce is in flight. Shortcut: one backend instance only. `blockchain.service.ts` `contract` getter (L60-67).
  - Problem: every mint and every `markUsed` is sent from one wallet. Two requests at once read the same pending nonce and one is rejected. PRD asks for 500 concurrent scans; three retries are not enough, so scans return 502 and purchases end as `PENDING_MINT`.
  - Fix: wrap the wallet: `new ethers.NonceManager(wallet)` (ethers 6.17 is installed). `NonceManager` increments before the send, so call `.reset()` when a send throws, or one failed send leaves a nonce gap that blocks every later transaction. Add a `// shortcut:` comment: this is per-process, so it only holds with one backend instance.

- [x] **AUDIT-07 — Tickets are minted with a bare CID as `tokenURI`.** FIXED 2026-12-05 (`toIpfsUri`, moved to `shared/utils/ipfsUri.ts` so tickets do not load the Pinata client). `tickets.service.ts` L66 (`metadataURI: event.metadataCID`) and L77 (`tokenURI`).
  - Problem: the value is `bafy...` with no `ipfs://`, so wallets and explorers cannot load the metadata, and it cannot be changed after mint.
  - Fix: use the existing `toIpfsUri()` from `shared/utils/ipfs.ts` in both places. Must be done before any real mint.

- [x] **AUDIT-08 — The built server cannot start.** FIXED 2026-11-17: `tsc-alias` added, `"build": "tsc && tsc-alias"`; verified `node dist/server.js` loads all modules (stops only at the missing MongoDB). `backend/package.json` L8 (`"build": "tsc"`), `backend/Dockerfile` L15-24.
  - Problem: `tsc` does not rewrite the `@/` path alias. Verified: the emitted `dist/server.js` contains `require("@/shared/db/connect")`, which Node cannot resolve. Only `npm run dev` (tsx) works.
  - Fix: add `tsc-alias` as a dev dependency and set `"build": "tsc && tsc-alias"`. Check with `npm run build && node dist/server.js`.

### Should fix

- [ ] **AUDIT-09 — Failed mints lose the seat and cannot be recovered.** `tickets.service.ts` L100-128.
  - Problem: the catch block never restores `remainingQuota` or the `soldout` status; the `PENDING_MINT` row has no event ID and a random fake hash; a MongoDB error after a successful mint lands in the same branch and is logged as "not minted".
  - Fix: add `eventId` to the `Transaction` model and store it. Store the real `tx.hash` when one exists. When nothing was sent, give the seat back (`$inc: { remainingQuota: 1 }`, status back to `active`). TASK-BE-09's recovery engine needs these fields.

- [x] **AUDIT-10 — Relayer has no `ORGANIZER_ROLE`.** FIXED 2026-12-05 in the constructor (deploy with separate `ADMIN_ADDRESS` and `MINTER_RELAYER_ADDRESS`). `EventTicketNFT.sol` constructor (L94-96), `contracts/scripts/deploy.ts` L15-22.
  - Problem: the backend relayer calls `createEvent` (needs `ORGANIZER_ROLE`), but the constructor grants that role only to the admin. It works today only because both addresses default to the deployer, which makes the server's hot key the contract admin.
  - Fix: add `_grantRole(ORGANIZER_ROLE, minterRelayer);` in the constructor. Then deploy with separate `ADMIN_ADDRESS` and `MINTER_RELAYER_ADDRESS`.

- [ ] **AUDIT-11 — Event search runs user text as a regex.** `backend/src/features/events/events.service.ts` L122-125.
  - Problem: `GET /api/events?search=(` throws inside `new RegExp` and returns 500; a crafted pattern burns MongoDB CPU; length is unlimited. Public endpoint.
  - Fix: escape first: `query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')`. Add `.max(100)` to `search` in `events.schema.ts`.

- [ ] **AUDIT-12 — A past sale deadline fails late.** `events.schema.ts` L18-35, `events.service.ts` L55-94.
  - Problem: the schema allows `saleDeadline` in the past. The poster is pinned (permanent, billed), a `draft` row is saved, the contract reverts three times, and the user gets a 500.
  - Fix: add `.refine((d) => d.saleDeadline > new Date(), ...)` to `createEventBodySchema`.

- [ ] **AUDIT-13 — Used tickets stay on the marketplace.** `tickets.service.ts` `getResaleMarketplaceService` (L359).
  - Problem: redeeming a listed ticket cancels the listing on-chain (`markUsed`) but MongoDB keeps `isListed: true`.
  - Fix: filter with `{ isListed: true, isUsed: false }`.

- [ ] **AUDIT-14 — Two organizer pages cannot load images.** `frontend/next.config.ts`, `frontend/src/app/organizer/dashboard/page.tsx` L340, `frontend/src/app/organizer/events/new/page.tsx` L501 and L561.
  - Problem: `next/image` is used with `images.unsplash.com`, which is not allowed in the config. Next's loader throws "hostname is not configured". Other pages use plain `<img>` and work.
  - Fix: add `images: { remotePatterns: [{ hostname: 'images.unsplash.com' }] }` to `next.config.ts`. Read `frontend/AGENTS.md` first: this Next.js version differs from older ones.

- [ ] **AUDIT-15 — Contract resale path is thinly tested.** `contracts/test/EventTicketNFT.test.ts`.
  - Missing tests: direct transfer reverts (AUDIT-02), sale after `saleDeadline` reverts, `cancelListing`, refund of an overpayment in `buyResoldTicket`.

- [x] **AUDIT-16 — Three near-copies of the receipt check.** FIXED 2026-12-05 (`findContractEvent`). `blockchain.service.ts` L170-300.
  - Fix: one private helper that takes the tx hash, the event name and a match function, fetches the receipt, checks `status === 1`, checks `log.address` (AUDIT-03) and returns the parsed args. Keep the three public methods as thin callers so `tickets.service.ts` and its tests do not change. Keep the price-mismatch 400 in `verifyListingCreatedOnChain`.

- [ ] **AUDIT-17 — Unused code to delete** (each was checked with a whole-tree search):
  - `frontend/src/lib/mockData.ts`: `MOCK_TRANSACTIONS`, `MOCK_ANALYTICS`, `TransactionItem`, `CheckInRecord`, `OrganizerAnalytics`.
  - `frontend/src/components/ui/Card.tsx`: `CardHeader`, `CardTitle`, `CardDescription`, `CardFooter`.
  - `THIRDWEB_CLIENT_ID` in `backend/src/config/env.schema.ts`, `.env.example`, `.env.docker` and `env.schema.test.ts`: required at startup, read nowhere.
  - The `resaleListings` line in `EVENT_TICKET_NFT_ABI`.
  - The try/catch in `events.service.ts` L70-94 that only rethrows.
  - Page/limit defaults in `tickets.service.ts` L153-154 and L373-374 (zod already sets them).
  - The six `.gitkeep` files under `backend/src/` (the folders have files).

### Nice to have

- [ ] **AUDIT-18 — Oversized poster returns 500.** `events.routes.ts` L11-13, `shared/middleware/errorHandler.ts`. Multer's error has no `statusCode`. Fix: in `errorHandler`, map `err.name === 'MulterError'` to 400.
- [ ] **AUDIT-19 — Bad `eventId` filter returns 500.** `tickets.validation.ts` L25. Fix: validate with the 24-hex regex already used by `purchaseSchema`.

### Full test pass (2026-11-17, after pulling BE-09/BE-10)
- Contracts 13/13, backend 370/370 (38 suites, passes with no `.env`), `tsc --noEmit` clean, frontend `next build` passes.
- Fixed: `listener.service.test.ts` now mocks `@/config/env` (it used the real `env.ts`, which calls `process.exit(1)` without a `.env` and aborted the whole Jest run; one test also depended on `CONTRACT_DEPLOYMENT_BLOCK` being large).
- **Deferred, not fixed — frontend lint errors (3):** `npm run lint` fails with 3 errors and 53 warnings (mostly unused imports and `<img>`, overlaps AUDIT-17).
  - `no-explicit-any` at `frontend/src/app/organizer/events/new/page.tsx:141` and `frontend/src/app/page.tsx:256`: replace `any` with a real type.
  - setState called synchronously inside an effect at `frontend/src/components/tickets/DynamicQRModal.tsx:72`: needs a restructure of the effect. Riskier, because it touches the 30s QR countdown, so review the modal first.
- Not tested: nothing ran against real Optimism Sepolia, Thirdweb or Pinata. AUDIT-14 (`next/image` host) not reproduced.

### Seen, not written up
- Any organizer can redeem tickets of another organizer's event (`verifyTicketService` does not check the event's `organizerId`).
- Events never move to `ended`.
- Prices below 1e-7 ETH make `ethers.parseEther(price.toString())` throw (number prints as `1e-7`).
- MongoDB has no password in `docker-compose.yml` (dev only).
- `GET /api/events/:id` returns `draft` events to anyone.
- Rate limiting was added in TASK-BE-10 (not re-audited).

---

## ⏳ What Needs to be Done Next

### **Phase 2: Backend API & Event Listener (`backend/`) — IN PROGRESS**
- [ ] Fix audit findings AUDIT-01 to AUDIT-07 (AUDIT-08 done, AUDIT-01 payment part done; see **🔍 Audit Findings** above).
- [x] Initialize Express + TypeScript project & MongoDB Mongoose connection.
- [x] Implement database models (`User`, `Event`, `Ticket`, `Transaction`, `SyncState`).
- [x] Implement Thirdweb Embedded Wallet authentication & JWT middleware.
- [x] Implement IPFS / Pinata metadata upload service.
- [x] Implement Event Management APIs (`POST /api/events`, `GET /api/events`, `GET /api/events/:id`).
- [x] Implement Ticket Purchase & Relayer Minting service with retry logic.
- [x] Implement Ticket Resale API & Marketplace Lifecycle.
- [x] Implement Dynamic 30s QR Verification Engine (`POST /api/tickets/verify`).
- [x] Implement Blockchain Event Listener & catch-up block sync engine.
- [x] Implement Rate Limiting & Security Hardening.
- [x] Local-chain end-to-end test suite (Hardhat).
- [x] Add required `location` field to `Event` model, creation schema, ERC-721 metadata, and event APIs (TASK-BE-11).
- [x] Implement Ticket Ownership History API (`GET /api/tickets/:tokenId/history`, TASK-BE-12).
- [x] Organizer Analytics API (`GET /api/organizer/analytics`, TASK-BE-13).
- [x] Admin Monitoring API (`/api/admin/*`, TASK-BE-14).
- [x] Primary purchase payment: verified on-chain ETH payment before mint (TASK-BE-15).

---

### **Phase 3: Frontend Application (`frontend/`) — IN PROGRESS (UI Suite Ready)**
- [x] Initialize Next.js app with TailwindCSS, Lucide icons & Framer Motion design system.
- [x] Implement Shell Layout & Navigation (Navbar with Role Switcher & Wallet Preview, Footer).
- [x] Implement Buyer UI (Homepage catalog, Event detail, Purchase modal, My Tickets gallery).
- [x] Implement Dynamic QR Code Generator (30s ticker, countdown bar, rotating nonce).
- [x] Implement Organizer UI (4-step Event creation wizard & Mobile QR scanner interface).
- [x] Implement Admin Monitoring Dashboard & System Audit Log.
- [ ] Integrate Thirdweb Web3 SDK & REST API hooks with Backend endpoints (`/api/*`).

---

### **Phase 4: DevOps, Infrastructure & Testing (`devops/`) — FINAL**
- [ ] Docker containerization (`docker-compose.yml`).
- [ ] GitHub Actions CI/CD setup.
- [ ] End-to-end integration test execution.
