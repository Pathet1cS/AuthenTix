# MEMORYBANK: AuthenTix, read this first (agents)

Last updated 2026-12-09. Open work lives in `TODO.md` (section 5 is the live follow-up list). Long history and the full audit write-up are in `docs/MEMORYBANK-HISTORY.md` (look there only for the detail behind a specific task, AUDIT-NN or known gap). Human setup guide: `README.md`.

## 1. State in one paragraph
Web3 NFT ticketing (thesis project). All features work end to end on a **local Hardhat chain** (id 31337): Thirdweb email login, create event (poster + metadata to Pinata IPFS, registered on-chain), buy (buyer's wallet pays the organizer, backend relayer mints the ERC-721), resale list/cancel/buy (price-capped on-chain), wallet-signed 30s dynamic QR, gate scan marks the ticket used on-chain. Verified in a real browser on 2026-12-08 (UI) plus an API-level run incl. a second buyer purchasing a listing. **Not deployed to Optimism Sepolia** (optional). Bar for this project is "works and is testable", not polish. Not done: frontend Docker image, CI, a scripted browser E2E, UI test of buying a resale listing with a 2nd account, Sepolia deploy, mac/Linux test of the script. Everything is on `master` (PRs up to 25 merged; PR 26 = this doc update).

## 2. Commands
```
node scripts/local.mjs up          # Mongo + chain (Docker), deploy on fresh chain, reset Mongo chain data, write env, npm install, start backend + website
node scripts/local.mjs status | down
node scripts/local.mjs fund 0xWALLET [eth]      # test ETH from Hardhat account #0
node scripts/local.mjs organizer 0xWALLET       # role -> organizer (wallet must have signed in once); then refresh JWT
cd backend  && npm test | npm run test:e2e | npm run build   # jest; e2e = own Hardhat node on 8546 + in-memory Mongo; build = tsc && tsc-alias
cd contracts && npx hardhat test | npm run deploy:sepolia
cd frontend && npm run dev | npm run build | npm run lint | npm test
```
Script facts: needs Node 18+ and Docker; backend and website run on the host (logs `.local/*.log`, pids `.local/pids.json`), `up` waits up to 10 min for each (slow disks), only tested on Windows. Only the `mongodb` and `chain` containers are used locally; the compose `backend` service is not set up for the local chain. Stopping the chain wipes it; `up` then redeploys and drops every Mongo collection except `users`.

## 3. Architecture and file map
- `contracts/`: Hardhat 2 + OpenZeppelin 5. `src/EventTicketNFT.sol` (ERC-721; roles admin/organizer/minter; `createEvent`, `mintTicket`, `createListing`, `cancelListing`, `buyResoldTicket`, `markUsed`, pause; direct transfers blocked by `_update` override, revert "Use marketplace"), `scripts/deploy.ts`, `test/`, `Dockerfile` (local chain image). Local deploy from Hardhat account #0 as the first tx gives a fixed address `0x5FbDB2315678afecb367f032d93F642f64180aa3`.
- `backend/` (Express 4, TS 5, Mongoose 8, ethers 6, zod, jest): `src/app.ts` (helmet, cors, 100 req/min rate limit, routers), `src/server.ts`, `src/config/` (`env.schema.ts` zod; `thirdweb.ts`), `src/shared/{models,services,middleware,utils}` (`blockchain.service.ts` = relayer + receipt verification, `nonce.service.ts`, `jwt.ts`, `signature.ts`, `ipfs.ts`, `thirdwebUser.ts`), `src/features/{auth,events,tickets,organizer,admin,listener}`.
  - API: `POST /api/auth/login`; `GET/POST /api/events`, `GET /api/events/:id`; `POST /api/tickets/purchase`, `GET /api/tickets/purchase/eligibility/:eventId`, `GET /api/tickets/my`, `POST /api/tickets/verify`, `POST /api/tickets/resell`, `DELETE /api/tickets/resell/:tokenId`, `POST /api/tickets/resell/purchase`, `GET /api/tickets/resale`, `GET /api/tickets/:tokenId/history`; `GET /api/organizer/analytics`; `GET /api/admin/{transactions,sync-status}`, `POST /api/admin/sync/resync`. Responses `{ success, data }` via `sendSuccess`/`sendError`.
  - Listener (`features/listener/`): mirrors `TicketMinted/Transferred/Used` into Mongo with a `SyncState` checkpoint; HTTP polling when `WS_RPC_URL` is unset.
  - Models: `User, Event, Ticket, Transaction, SyncState, Counter, UsedNonce`.
- `frontend/` (Next.js 16 App Router, React 19, Tailwind 4, thirdweb 5.122): `src/app/*` pages (`/`, `events/[id]`, `my-tickets[/id]`, `resale`, `organizer/{dashboard,events/new,scanner}`, `admin/dashboard`), `src/components/{auth,events,tickets,layout,ui}`, `src/lib/` (`api/{client,types,endpoints}.ts`, `thirdweb.ts` chain switch, `chain.ts` user-signed contract calls, `purchase.ts`, `qr.ts`, `views.ts`, `format.ts`, `useApiData.ts`, `auth/`). No mock data left.
- `scripts/local.mjs`, `docker-compose.yml` (`mongodb`, `chain`, `backend`), `docs/` (history, specs, plans), `TODO.md`, `PRD ChatGPT.md` (source of truth for requirements).

## 4. Config facts
- `backend/.env` (gitignored): `PORT=3001`, `MONGO_URI`, `JWT_SECRET` (>=32 chars), `THIRDWEB_CLIENT_ID`, `THIRDWEB_SECRET_KEY`, `RELAYER_PRIVATE_KEY`, `PINATA_JWT`, `PINATA_GATEWAY`, `CONTRACT_ADDRESS`, `RPC_URL`, `AUTH_DOMAIN=localhost:3000`, `CONTRACT_DEPLOYMENT_BLOCK`, optional `WS_RPC_URL`. `scripts/local.mjs up` writes the chain-related ones; the three external keys are the user's.
- `frontend/.env.local` (gitignored): `NEXT_PUBLIC_THIRDWEB_CLIENT_ID`, `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_CONTRACT_ADDRESS`, `NEXT_PUBLIC_LOCAL_RPC_URL` (set = local chain 31337, unset = Optimism Sepolia 11155420), optional `NEXT_PUBLIC_IPFS_GATEWAY`.
- Thirdweb client ID and secret key **must be from the same project**, and `localhost:3000` must be an allowed domain. Mismatch gives login error "Wallet is not a registered Thirdweb account" (backend `getUser` queries the secret key's project). In-app wallets are per project.
- `AUTH_DOMAIN` must equal the website host exactly (`localhost:3000`).
- Local relayer/deployer = Hardhat account #0 test key (public, local only). `backend/.env.docker` is tracked by git: never put real keys in it.
- Secrets: never print them, never commit `.env*`; users put keys in the files themselves.

## 5. Behaviour you must know
- Roles: new users are `buyer`. Organizer/admin only via Mongo (`scripts/local.mjs organizer`). Role is in the JWT (`localStorage['authentix.jwt']`): refresh the token after a role change.
- Login: client signs a domain-bound payload (key order fixed, `serializeLoginPayload` in backend and `lib/auth/loginPayload.ts` in frontend must match); nonces are single-use; first login verifies the email with Thirdweb.
- Purchase: paid events need `paymentTxHash` (buyer wallet to organizer wallet, verified on-chain, replay -> 409); max 4 tickets per wallet; relayer mints; mint failures are recorded `PENDING_MINT` with an `[ADMIN_ALERT_*]` log. Free events skip payment.
- Resale: listing and buying are signed by the user's wallet on-chain, then the API verifies the receipt (price cap, deadline, contract address, claimed tx hash).
- QR: payload `{tokenId, walletAddress, nonce, expiresAt, signature}`, valid 30s; verified by an organizer/admin JWT at `POST /api/tickets/verify`. The scanner page accepts a pasted payload (no camera needed).
- Tests: backend suites need a local `.env`; `provider.getBlockNumber()` is cached by ethers (use raw `eth_blockNumber`); `POST /api/tickets/resell` returns 200.
- The built-in browser pane cannot use a camera; to test the scanner, read the QR value from the React fiber of the `QRCodeSVG` and paste it into the scanner's box.

## 6. Open items and known gaps (details in `TODO.md` section 5 and `docs/MEMORYBANK-HISTORY.md`)
- Audit items still open: AUDIT-09 (failed mints lose the seat, no recovery), 11 (event search runs user text as regex), 12 (late sale-deadline failure), 13 (used tickets stay on the marketplace), 14 (two organizer pages cannot load images), 15 (thin contract resale tests), 17 (unused code), 18 (oversized poster returns 500), 19 (bad `eventId` filter returns 500). All must-fix audit items (01 to 08, 10, 16) are fixed.
- `POST /api/tickets/verify` does not check that the scanning organizer owns the ticket's event.
- Possible purchase/listener double quota decrement race; payment accepted at 1 confirmation with no time bound; `LISTENER_CHECKPOINT_INTERVAL` is unused; reorgs and the WebSocket path are untested.
- Frontend `npm run lint` has 3 errors and many warnings (deferred).
- Poster images from the Pinata public gateway can show `ERR_BLOCKED_BY_RESPONSE.NotSameOrigin`; page copy says "Optimism Sepolia" even in local mode.
- For Optimism Sepolia: deploy the contract with a funded key, set the contract address, deployment block, `RPC_URL` and a funded relayer, leave `NEXT_PUBLIC_LOCAL_RPC_URL` unset, and do not use `scripts/local.mjs` (it forces local settings).

## 7. Working conventions
- Branch from `master`, open a PR, do not merge without the user's go-ahead. PR bodies and commits follow the attribution rules given in the session.
- Do not commit lockfile churn from `npm install`, `.local/`, logs, or env files.
- Backend features follow `routes -> controller -> service` with zod validation; keep `serialize*Payload` functions in sync across backend and frontend.
- Update this file and `TODO.md` when the state changes; keep this file short and current, move long narrative to `docs/MEMORYBANK-HISTORY.md`.
