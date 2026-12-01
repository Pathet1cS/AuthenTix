# TASK-BE-15 Primary Purchase Payment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A paid event mints a ticket only after the buyer's verified ETH payment to the organizer; one payment buys one ticket, and a paid-but-unminted purchase is always recorded as `PENDING_MINT`.

**Architecture:** Buyer sends ETH to the organizer, then calls `POST /api/tickets/purchase { eventId, paymentTxHash }`. A new `BlockchainService.verifyPaymentOnChain` checks the tx; the service claims the hash by inserting the purchase's `Transaction` row (unique `paymentTxHash`) before any quota change or mint, then updates that row on success.

**Tech Stack:** Express 4, TypeScript 5, Mongoose 8, ethers 6, Jest + mongodb-memory-server, supertest.

**Spec:** `docs/superpowers/specs/2026-12-01-task-be-15-primary-purchase-payment-design.md`

## Global Constraints

- Backend only. No contract change, no frontend change.
- `paymentTxHash` format: `/^0x[a-fA-F0-9]{64}$/` (same regex as resale schemas); stored and compared **lowercased**.
- Payee = `User.walletAddress` of `event.organizerId`; all wallet comparisons lowercase.
- Expected payment: `ethers.parseEther(event.ticketPrice.toString())`; accept `value >= expected`.
- Free events (`ticketPrice === 0`) keep today's flow exactly; `paymentTxHash` ignored.
- Verification failures → 400. Reused payment → 409. Run tests from `backend/`: `npm test`.
- Every commit ends with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Same hash resubmitted in different hex case → must be 409, not a second mint (Task 2 test `rejects a reused payment hash in different case`).
2. Payment tx still pending (`getTransactionReceipt` returns null) → 400 and **no** claim row, so the buyer can retry with the same hash (Task 1 + Task 2 test `pending payment leaves no claim`).
3. Payment exactly equal to a decimal price like `0.1` ETH → accepted (Task 1 test `accepts value exactly equal`).
4. Listener already wrote the mint row (duplicate mint `txHash`) → purchase still succeeds, no false `PENDING_MINT` (Task 2 test `listener-first mint row`).
5. Payment tx with `to: null` (contract creation) → 400, not a crash (Task 1 test).

---

### Task 1: `verifyPaymentOnChain`

**Files:**
- Modify: `backend/src/shared/services/blockchain.service.ts` (add method after `verifyListingSoldOnChain`)
- Test: `backend/src/shared/services/blockchain.service.test.ts` (new `describe('verifyPaymentOnChain')` inside `resale receipt verification methods`, reusing its `mockProvider`; add `getTransaction: jest.fn()` to that mock)

**Interfaces:**
- Produces: `verifyPaymentOnChain(params: { txHash: string; fromWallet: string; toWallet: string; minValueWei: bigint }): Promise<void>` — resolves when valid, throws `createError(msg, 400)` otherwise.

- [ ] **Step 1: Write failing tests.** Valid tx = `getTransaction → { from: '0xAAA…(checksummed buyer)', to: '0xBBB…(payee)', value: 100000000000000000n }`, `getTransactionReceipt → { status: 1 }`, `minValueWei: ethers.parseEther('0.1')`.
  - `accepts value exactly equal` → resolves.
  - `accepts overpayment` (value `2n * 10n**17n`) → resolves.
  - `rejects unknown tx` (`getTransaction → null`) → rejects `{ statusCode: 400 }`.
  - `rejects pending tx` (receipt `null`) and `rejects reverted tx` (`status: 0`) → 400.
  - `rejects wrong sender`, `rejects wrong payee`, `rejects to: null`, `rejects underpayment` (value `parseEther('0.09')`) → 400.
- [ ] **Step 2:** `npx jest src/shared/services/blockchain.service.test.ts -t verifyPaymentOnChain` → FAIL (`verifyPaymentOnChain is not a function`).
- [ ] **Step 3: Implement** using `this.provider.getTransaction` and `this.provider.getTransactionReceipt`; compare `from`/`to` with `.toLowerCase()`; `tx.to` may be null.
- [ ] **Step 4:** same command → PASS; `npx jest src/shared/services` → all PASS.
- [ ] **Step 5: Commit** `feat(backend): verify primary-sale ETH payment on-chain (TASK-BE-15)`.

### Task 2: Paid purchase flow

**Files:**
- Modify: `backend/src/shared/models/transaction.model.ts` — add `paymentTxHash?: string` (`type: String, unique: true, sparse: true, lowercase: true, trim: true`).
- Modify: `backend/src/features/tickets/tickets.controller.ts:23-42` — `purchaseSchema` gains `paymentTxHash: z.string().regex(/^0x[a-fA-F0-9]{64}$/, 'Invalid payment transaction hash').optional()`; pass it to the service.
- Modify: `backend/src/features/tickets/tickets.service.ts` `purchaseTicketService`.
- Test: `backend/src/features/tickets/tickets.service.test.ts`, `backend/src/features/tickets/tickets.purchase.test.ts`.

**Interfaces:**
- Consumes: Task 1 `blockchainService.verifyPaymentOnChain`; `isDuplicateKeyError` from `@/shared/utils/mongoErrors`; `User` model.
- Produces: `purchaseTicketService(buyerWallet: string, eventId: string, paymentTxHash?: string): Promise<PurchaseTicketResult>` (result shape unchanged).

**Flow for `ticketPrice > 0`** (free events: unchanged):
1. `Event.findById` → 404.
2. No `paymentTxHash` → 400 `'Payment transaction hash is required for paid events'`.
3. Payee: `User.findById(event.organizerId)`; missing → 500 `'Event organizer wallet not found'`.
4. `verifyPaymentOnChain({ txHash, fromWallet: buyer, toWallet: payee, minValueWei })` (no claim yet).
5. Claim: `Transaction.create({ txHash: 'pending_mint_' + hash, type: 'mint', tokenId: '0', fromWallet: ZeroAddress, toWallet: buyer, price: ticketPrice, timestamp: now, status: 'PENDING_MINT', paymentTxHash: hash })`; duplicate key → 409 `'Payment transaction already used'`.
6. Existing checks (sold out, not active, deadline, not on-chain), quota decrement, mint. Any throw from here: keep the claim row, `console.error('[ADMIN_ALERT_PAID_NOT_MINTED]', { buyerWallet, eventId, paymentTxHash, reason })`, rethrow the original error (mint failure keeps today's 500 message).
7. Success: `Ticket.create` as today; then `Transaction.updateOne({ paymentTxHash: hash }, { txHash: mintHash, tokenId, status: 'SUCCESS' })`. On duplicate key (listener already wrote the mint row): `deleteOne({ paymentTxHash: hash })`, then `updateOne({ txHash: mintHash }, { paymentTxHash: hash, price: ticketPrice })`.

Keep the free-event path byte-for-byte the current code (extract nothing unless it removes duplication between the two paths).

- [ ] **Step 1: Update existing tests.** Add `verifyPaymentOnChain: jest.fn()` to both files' `blockchainService` mocks. In `tickets.service.test.ts`, `createTestEvent` creates an organizer `User` (wallet `0x9999…9999`) and uses its `_id`; existing purchase tests pass `PAY = '0x' + 'a'.repeat(64)`. In `tickets.purchase.test.ts`, same for `createEvent`, and send `paymentTxHash` in the body.
- [ ] **Step 2: Write failing tests** (service file unless noted):
  - `requires a payment hash for a paid event` → rejects 400, `withRetry` not called.
  - `free event purchases without a payment hash` (`ticketPrice: 0`) → succeeds, `verifyPaymentOnChain` not called.
  - `verifies payment against organizer wallet and price` → `verifyPaymentOnChain` called with `{ txHash: PAY, fromWallet: buyer, toWallet: '0x9999…', minValueWei: ethers.parseEther('0.05') }`.
  - `success updates the claim row` → exactly one `Transaction`, `{ txHash: '0xmintSuccessHash', status: 'SUCCESS', paymentTxHash: PAY, tokenId: '101' }`.
  - `rejects a reused payment hash in different case` → second call with `PAY.toUpperCase().replace('0X','0x')` rejects 409; `withRetry` called once.
  - `pending payment leaves no claim` → `verifyPaymentOnChain` rejects 400 → `Transaction.countDocuments() === 0`, quota unchanged.
  - `sold out after paying keeps PENDING_MINT` (`remainingQuota: 0, status: 'soldout'`) → rejects `'Event is sold out'`; row `{ status: 'PENDING_MINT', paymentTxHash: PAY }` exists; `[ADMIN_ALERT_PAID_NOT_MINTED]` logged.
  - `mint failure keeps the paid row traceable` → existing PENDING_MINT test also asserts `paymentTxHash: PAY`.
  - `listener-first mint row` → pre-insert `Transaction { txHash: '0xmintSuccessHash', status: 'SUCCESS', type: 'mint', tokenId: '101', … }`; purchase resolves; one row for that hash with `paymentTxHash: PAY`; no `pending_mint_` row left.
  - Integration (`tickets.purchase.test.ts`): `rejects malformed paymentTxHash` → 400.
- [ ] **Step 3:** `npx jest src/features/tickets` → new tests FAIL.
- [ ] **Step 4: Implement** the model field, schema, and flow above.
- [ ] **Step 5:** `npx jest src/features/tickets src/shared` → PASS.
- [ ] **Step 6: Commit** `feat(backend): require verified ETH payment before primary mint (TASK-BE-15)`.

### Task 3: `payeeWallet` on event detail

**Files:**
- Modify: `backend/src/features/events/events.service.ts` `getEventByIdService`.
- Test: `backend/src/features/events/events.service.test.ts` (`describe('getEventByIdService')`).

**Interfaces:**
- Produces: `getEventByIdService(id: string)` returns the event as a plain object plus `payeeWallet: string | null` (organizer's `walletAddress`, lowercase), or `null`. Controller unchanged.

- [ ] **Step 1: Failing tests:** `returns payeeWallet of the organizer` (create `User` organizer, event with its `_id` → `payeeWallet` equals its wallet lowercased; `_id`, `name` still present); `payeeWallet is null when organizer is missing`.
- [ ] **Step 2:** `npx jest src/features/events/events.service.test.ts -t getEventByIdService` → FAIL.
- [ ] **Step 3: Implement** with `Event.findById(id).lean()` + `User.findById(event.organizerId).select('walletAddress').lean()`.
- [ ] **Step 4:** `npx jest src/features/events` → PASS.
- [ ] **Step 5: Commit** `feat(backend): expose organizer payee wallet on event detail (TASK-BE-15)`.

### Task 4: E2E, docs, full verification

**Files:**
- Modify: `backend/e2e/local-chain.e2e.test.ts` purchase test (~L131).
- Modify: `TODO.md` (tick BE-15), `MEMORYBANK.md` (Last Updated, status line + test count, "What Has Been Done" entry, AUDIT-01 note: payment done, per-wallet limit still open).

- [ ] **Step 1:** In the purchase e2e test, before the API call: `const pay = await wallets.buyer1.sendTransaction({ to: wallets.organizer.address, value: ethers.parseEther('0.01') }); await pay.wait();` and send `{ eventId, paymentTxHash: pay.hash }`. Add: resending the same hash → 409.
- [ ] **Step 2:** `npm test` → all suites PASS; `npx tsc --noEmit` clean; `npm run test:e2e` (needs `contracts/` compiled) → PASS. Record counts.
- [ ] **Step 3:** Update `TODO.md` and `MEMORYBANK.md` with the recorded counts.
- [ ] **Step 4: Commit** `docs: record TASK-BE-15 primary purchase payment (spec, plan, MEMORYBANK)` (include this plan file).
