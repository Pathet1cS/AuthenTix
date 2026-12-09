# Project TODO & Development Roadmap

> **Platform:** Web3 Decentralized E-Ticketing Platform (AuthenTix)  
> **Architecture:** Hybrid Web2 + Web3 (Optimism Sepolia Testnet + Express Backend + MongoDB + Next.js)  
> **Source of Truth:** PRD (`PRD ChatGPT.md`)

This file tracks all remaining tasks for engineers and AI agents working on this codebase. Tasks are divided into clear domain sections (**Blockchain**, **Backend**, **Frontend**, **DevOps & Testing**). Mark completed tasks with `[x]`.

---

## 📌 Project Overview & Structure

```
AuthenTix/
├── contracts/          # Smart Contracts (Hardhat / Foundry, Solidity, OpenZeppelin)
├── backend/            # Express.js, TypeScript, MongoDB, Event Listener
├── frontend/           # Next.js, React, TailwindCSS, Thirdweb SDK
└── TODO.md             # This task tracking document
```

---

## 🌐 1. Blockchain & Smart Contracts (`contracts/`)

- [x] **TASK-BC-01: Project Setup & Hardhat Environment**
  - Initialize `contracts/` package with Hardhat/Foundry, TypeScript, Ethers.js v6 / Viem.
  - Configure Optimism Sepolia testnet connection in `hardhat.config.ts`.
  - Install `@openzeppelin/contracts` dependency.

- [x] **TASK-BC-02: Implement `EventTicketNFT.sol` Smart Contract**
  - Inherit `ERC721Enumerable`, `AccessControl`, `Pausable`, `ReentrancyGuard`.
  - Define roles: `DEFAULT_ADMIN_ROLE`, `ORGANIZER_ROLE`, `MINTER_ROLE`.
  - Define struct `EventConfig`:
    ```solidity
    struct EventConfig {
        uint256 maxResalePrice;
        uint256 saleDeadline;
        uint256 totalSupply;
        uint256 mintedSupply;
    }
    ```
  - Implement `createEvent(...)` to initialize event config (restricted to `ORGANIZER_ROLE`).
  - Implement `mintTicket(address buyer, string calldata tokenURI)` (restricted to `MINTER_ROLE`).
  - Implement `createListing(uint256 tokenId, uint256 price)` (enforce `price <= maxResalePrice` and `block.timestamp <= saleDeadline`).
  - Implement `buyResoldTicket(uint256 tokenId)` (payable, transfer ownership, validate status).
  - Implement `markUsed(uint256 tokenId)` (restricted to backend relayer / `ORGANIZER_ROLE`).
  - Implement emergency `pause()` and `unpause()`.
  - Emit events: `TicketMinted`, `TicketTransferred`, `TicketUsed`.

- [x] **TASK-BC-03: Smart Contract Unit Tests**
  - Write tests covering event creation by organizers.
  - Test ticket minting with `MINTER_ROLE` authority only.
  - Test resale rules enforcement (fails if price > `maxResalePrice` or after `saleDeadline`).
  - Test ticket redemption with `markUsed()`.
  - Test `Pausable` and `ReentrancyGuard` protection.
  - Achieve 100% test coverage for access control and transaction boundaries.

- [x] **TASK-BC-04: Deployment & Verification Script**
  - Write deployment script to Optimism Sepolia testnet.
  - Export contract ABI and deployed address to backend and frontend shared config.
  - Verify contract source code on Etherscan / Blockscout.

---

## ⚙️ 2. Backend API & Event Listener (`backend/`)

- [x] **TASK-BE-01: Backend Architecture & Server Setup**
  - Initialize Node.js + Express + TypeScript project structure.
  - Set up environment variable validation (`dotenv` / `zod`).
  - Connect to MongoDB database with Mongoose.
  - Configure global error handling and response formatter middleware.

- [x] **TASK-BE-02: Database Models & Schemas**
  - Define `User` schema (`walletAddress` [unique], `email` [unique], `name`, `role`).
  - Define `Event` schema (`organizerId`, `name`, `description`, `eventDate`, `ticketPrice`, `maxResalePrice`, `saleDeadline`, `totalCapacity`, `remainingQuota`, `posterCID`, `status`).
  - Define `Ticket` schema (`tokenId` [unique], `eventId`, `ownerWallet`, `tokenURI`, `mintTxHash`, `lastTransferTxHash`, `blockNumber`, `isUsed`, `usedAt`).
  - Define `Transaction` schema (`txHash` [unique], `type` [mint|transfer|resell], `tokenId`, `fromWallet`, `toWallet`, `price`, `timestamp`).
  - Define `SyncState` schema (`lastProcessedBlock`).

- [x] **TASK-BE-03: Authentication & Thirdweb Embedded Wallet Integration**
  - Implement `POST /api/auth/login` (verify Thirdweb auth payload/signature).
  - Issue JWT tokens on successful authentication.
  - Create auth middleware (`authenticateJWT`, `authorizeRole('organizer')`, `authorizeRole('admin')`).
  - Bind the signed payload to a domain (`AUTH_DOMAIN`) and statement to prevent cross-site signature replay.
  - Verify the claimed email against Thirdweb (`getUser`) on first signup before creating the user.

- [x] **TASK-BE-04: IPFS Metadata Upload Service**
  - Integrate Pinata SDK (`pinata@2`, JWT auth) as a shared IPFS service.
  - Implement validated poster upload (5MB cap, JPEG/PNG/WebP allowlist, magic-byte check).
  - Implement ERC-721 metadata JSON builder and upload; store `metadataCID` on the event.

- [x] **TASK-BE-05: Event Management API**
  - `POST /api/events`: Create new event, upload metadata to IPFS, and store in MongoDB.
  - `GET /api/events`: List active events with filtering, pagination, and search.
  - `GET /api/events/:id`: Retrieve single event details.

- [x] **TASK-BE-06: Ticket Purchase & Blockchain Relayer Service**
  - `POST /api/tickets/purchase`:
    1. Validate payment / order details.
    2. Backend relayer wallet invokes smart contract `mintTicket(buyerWallet, tokenURI)`.
    3. Handle failure recovery: retry minting up to 3 times; if still failing, mark transaction as `PENDING_MINT` and notify admin (FR-13 / failure rules).
    4. Return `tokenId` and `txHash`.

- [x] **TASK-BE-07: Ticket Resale API**
  - `GET /api/tickets/my`: Authenticated user ticket catalog with status filtering (`all`, `active`, `resale`, `used`) and pagination.
  - `POST /api/tickets/resell`: Create resale listing, validate anti-scalping price cap (`<= maxResalePrice`), check deadline, and verify on-chain `ListingCreated` event.
  - `DELETE /api/tickets/resell/:tokenId`: Cancel resale listing and verify on-chain `ListingCancelled` event.
  - `POST /api/tickets/resell/purchase`: Fulfill secondary purchase, transfer ownership, verify `ListingSold` event, and log `resell` transaction.
  - `GET /api/tickets/resale`: Public secondary marketplace catalog with sorting and pagination.

- [x] **TASK-BE-08: Dynamic QR & Verification Engine**
  - Implement verification logic for `POST /api/tickets/verify`:
    - **Step 1:** Verify cryptographic signature using owner's wallet address.
    - **Step 2:** Verify QR code timestamp (must not be expired, < 30 seconds validity).
    - **Step 3:** Verify nonce has not been used (prevent replay attacks).
    - **Step 4:** Query blockchain `ownerOf(tokenId)` to verify current owner.
    - **Step 5:** Verify ticket status is not already `isUsed`.
    - **Step 6:** Atomically update ticket status to `isUsed = true` and call `markUsed(tokenId)` on-chain.

- [x] **TASK-BE-09: Blockchain Event Listener & Recovery Engine**
  - Implement standalone background listener service watching Optimism Sepolia logs:
    - `TicketMinted`
    - `TicketTransferred`
    - `TicketUsed`
  - Maintain `SyncState` with `lastProcessedBlock`.
  - Replicate all on-chain events into MongoDB cache.
  - Implement startup catch-up & recovery process: query missing logs from `lastProcessedBlock` up to `latestBlock` on startup.

- [x] **TASK-BE-10: Rate Limiting & Security Hardening**
  - Implement rate limiting middleware (100 requests per minute per IP/user).
  - Implement CORS, Helmet, and input validation for all endpoints.

- [x] **TASK-BE-11: Event Location Field** *(PRD FR-02: "Location")*
  - Add `location` to the `Event` model, `createEventBodySchema`, and the ERC-721 metadata attributes.
  - Return it from `GET /api/events` and `GET /api/events/:id`.
  - Not in PRD (UI-only, decide before wiring): `category`, organizer display name, USD price.

- [x] **TASK-BE-12: Ticket Ownership History API** *(supports TASK-FE-04 provenance view; not in PRD §9)*
  - `GET /api/tickets/:tokenId/history`: chronological `Transaction` rows for the token (`mint`, `transfer`, `resell`, `redeem`) with `txHash`, wallets, price, timestamp.

- [x] **TASK-BE-13: Organizer Analytics API** *(PRD §5 Organizer: "View event analytics"; no endpoint in §9)*
  - `GET /api/organizer/analytics` (`organizer`/`admin` only): the caller's events with tickets sold, remaining quota, revenue, attendance rate, and recent check-ins (`redeem` transactions).

- [x] **TASK-BE-14: Admin Monitoring API** *(PRD §5 Admin: "Monitor transactions", "Resolve synchronization failures"; no endpoint in §9)*
  - `GET /api/admin/transactions` (`admin` only): paginated transaction log, filterable by type and status (incl. `PENDING_MINT` / `FAILED`).
  - `GET /api/admin/sync-status`: listener `SyncState` (`lastProcessedBlock`, last update) vs. current chain head.
  - Resync (decided): `POST /api/admin/sync/resync { fromBlock }` stores `SyncState.resyncFromBlock`; the running listener replays from it on a 30s tick, no restart.

- [x] **TASK-BE-15: Primary Purchase Payment** *(PRD FR-04 step 2: "Payment succeeds" before mint)*
  - Problem: `POST /api/tickets/purchase` mints without taking any payment; `ticketPrice` is only recorded.
  - **Approach (decided): buyer pays ETH directly, backend verifies the tx, then relayer mints.** No contract change. Mirrors the resale tx-hash verification pattern.
  - Payee: the event organizer's wallet (`User.walletAddress` of `event.organizerId`).
  - Frontend: purchase modal sends `ticketPrice` ETH to the payee from the buyer's in-app wallet, then calls `POST /api/tickets/purchase` with `{ eventId, paymentTxHash }`.
  - Backend verifies the receipt before minting: tx succeeded, `from` = JWT wallet, `to` = payee, `value >= ticketPrice` (wei), and `paymentTxHash` not used before (unique field, rejects replay).
  - Free events (`ticketPrice = 0`) skip payment.
  - Paid-but-not-minted (mint retries exhausted, or sold out after paying): record as `PENDING_MINT` with the `paymentTxHash` and alert admin (PRD §13), visible in TASK-BE-14 for manual mint or refund.

---

## 🎨 3. Frontend Application (`frontend/`)

- [x] **TASK-FE-01: Next.js Scaffolding & Design System**
  - Initialize Next.js (TypeScript, React) app with TailwindCSS.
  - Establish cohesive color palette, modern typography, dark mode options, and glassmorphism styling.
  - Set up component library (Buttons, Cards, Modals, Badges, Toast Notifications).

- [x] **TASK-FE-02: Thirdweb SDK & Embedded Wallet Integration**
  - Configure `ThirdwebProvider` with Optimism Sepolia testnet setup.
  - Implement Embedded Wallet authentication component (Email & Google OAuth login without raw private keys).
  - Handle session state and JWT storage.

- [x] **TASK-FE-03: Buyer Portal - Homepage & Event Explorer**
  - Build responsive landing page featuring active events banner.
  - Build event catalog page with search, category filtering, and sorting.
  - Build event detail view displaying event poster, schedule, location, remaining tickets, and price.

- [x] **TASK-FE-04: Buyer Portal - Ticket Purchase & Management**
  - Build interactive ticket purchase modal and transaction status indicator.
  - Build "My Tickets" page listing all owned tickets fetched via API/blockchain.
  - Build ticket detail view with ownership provenance history.

- [x] **TASK-FE-05: Dynamic QR Code Generator Component**
  - Build component generating dynamic QR code for ticket entry:
    - Payload format:
      ```json
      {
        "tokenId": "...",
        "walletAddress": "...",
        "nonce": "...",
        "expiresAt": 1718910000,
        "signature": "0x..."
      }
      ```
    - Auto-regenerate QR code every 30 seconds with fresh nonce and valid signature.
    - Display visual countdown timer bar (30s ticker).

- [x] **TASK-FE-06: Ticket Resale Marketplace UI**
  - Build ticket resale listing interface (enforce resale price cap UI validation).
  - Build ticket resale marketplace tab allowing buyers to purchase resold tickets.

- [x] **TASK-FE-07: Organizer Portal - Event Creation & Management**
  - Build Event Creation wizard form:
    - Image poster uploader (previews & triggers IPFS upload).
    - Inputs for name, description, date, total capacity, ticket price, resale cap, sale deadline.
  - Build Organizer Dashboard showing sales analytics, remaining quota, and event status.

- [x] **TASK-FE-08: Organizer Portal - Ticket Verification Scanner UI**
  - Build mobile-friendly camera-based QR Code Scanner page.
  - Send scanned QR payload to `POST /api/tickets/verify`.
  - Display real-time verification feedback (Success: Green / Invalid: Red / Already Used: Yellow) with audio-visual cues.

- [x] **TASK-FE-09: Admin Dashboard UI**
  - Build platform monitoring view for system admins.
  - Display real-time sync status, transaction logs, and manual resync button.

---

## 🛠️ 4. DevOps, Infrastructure & Testing (`devops/`)

- [~] **TASK-DO-01: Containerization with Docker** *(partly done)*
  - [x] `backend/Dockerfile` (dev/prod stages) and `docker-compose.yml` with MongoDB, backend, and a local Hardhat `chain` service (`contracts/Dockerfile`, PR 25).
  - [x] `scripts/local.mjs`: one command to start Mongo + chain, deploy the contract, reset chain-derived Mongo data, and start backend + website (PR 25).
  - [ ] `Dockerfile` for `frontend`, and a compose service for it.
  - [ ] Make the compose `backend` service work against the local chain (today the script runs the backend on the host).

- [ ] **TASK-DO-02: CI/CD Pipeline**
  - Create `.github/workflows/ci.yml` for automated linting, smart contract testing, backend API testing, and frontend build verification.

- [~] **TASK-DO-03: End-to-End System Testing & Verification** *(manual run done 2026-12-08: login, create event, buy, resell, QR check-in all passed in a real browser on the local chain; a scripted E2E is not written)*
  - Write E2E test script testing full flow:
    1. Authenticate user.
    2. Create event as Organizer.
    3. Purchase ticket as Buyer.
    4. Verify NFT minted on Optimism Sepolia & synced in MongoDB.
    5. Generate dynamic QR code.
    6. Verify QR code as Organizer (check `isUsed` state updated).
    7. Verify duplicate scanning is rejected.

---

## 🔧 5. Follow-ups (as of 2026-12-09)

State: the app works end to end on a local Hardhat chain (README + `node scripts/local.mjs up`). Open items:

- [ ] **Optimism Sepolia deploy (optional for the thesis demo):** deploy `EventTicketNFT` with a funded key, set `CONTRACT_ADDRESS`, `CONTRACT_DEPLOYMENT_BLOCK`, `RPC_URL`, a funded relayer, and leave `NEXT_PUBLIC_LOCAL_RPC_URL` unset. Do not use `scripts/local.mjs` for this.
- [ ] **CI (TASK-DO-02)** and a frontend container (TASK-DO-01 remainder).
- [ ] **Organizer role assignment:** today only a Mongo edit / `scripts/local.mjs organizer <wallet>`. Consider an admin endpoint or UI.
- [ ] **UI test of buying a resale listing** with a second account (only covered at API level so far), and a browser E2E script.
- [ ] **`scripts/local.mjs` on macOS/Linux** is untested.
- [ ] **Poster images:** Pinata public gateway `NotSameOrigin` errors; use a dedicated gateway (`PINATA_GATEWAY` / `NEXT_PUBLIC_IPFS_GATEWAY`) if posters must show on every page.
- [ ] **Copy:** pages say "Optimism Sepolia" even in local mode.
- [ ] **Scanner:** `POST /api/tickets/verify` does not check that the scanning organizer owns the ticket's event.
- [ ] **Audit "should fix" items:** AUDIT-09, 11 to 15, 17 (see `MEMORYBANK.md`).
- [ ] **Repo hygiene:** `backend/.env.docker` is tracked by git (keep real keys out of it); `npm install` churns the three `package-lock.json` files on some machines.
