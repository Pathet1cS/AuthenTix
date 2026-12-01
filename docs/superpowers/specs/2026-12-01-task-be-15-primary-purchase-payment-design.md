# TASK-BE-15: Primary Purchase Payment — Design

**Date:** 2026-12-01 · **Branch:** `feature/be-15-primary-purchase-payment` (from `master`) · **Size:** small change

## Why
`POST /api/tickets/purchase` mints without taking payment (PRD FR-04 step 2, AUDIT-01). Tickets are free and a user can drain the quota and relayer gas.

## Goals / non-goals
- Goal: a paid event mints only after a verified on-chain ETH payment from the buyer to the organizer; one payment buys one ticket.
- Goal: a buyer who paid but got no ticket is always recorded for admin refund/re-mint.
- Non-goal (this task): frontend payment step (goes into the purchase modal when pages are wired to the API), per-wallet purchase limit (rest of AUDIT-01), manual re-mint/refund tooling (BE-14 follow-up), contract changes.
- Anti-goal: losing track of a verified payment.

## Approaches
1. **Buyer pays ETH directly, backend verifies the tx, relayer mints** (decided in TODO). No contract change; mirrors resale tx-hash verification.
2. Payable `mintTicket` on the contract: atomic, but needs a redeploy and the buyer pays gas for the mint.
3. Off-chain payment gateway: out of scope for a testnet thesis demo.

Picked 1. Frontend scope: backend only (user decision, 2026-12-01).

## Design
- **Request:** `POST /api/tickets/purchase { eventId, paymentTxHash? }`. `paymentTxHash` is `0x` + 64 hex. Required (400) when `event.ticketPrice > 0`; ignored for free events.
- **Payee:** `User.walletAddress` of `event.organizerId`. `GET /api/events/:id` returns it as `payeeWallet` so the frontend knows whom to pay.
- **Verification** (new `BlockchainService.verifyPaymentOnChain({ txHash, from, to, minValueWei })`): `getTransaction` + `getTransactionReceipt`; mined with `status === 1`, `from` = JWT wallet, `to` = payee, `value >= parseEther(ticketPrice)`. Any mismatch → 400.
- **Replay guard:** new `Transaction.paymentTxHash` (unique, sparse). Right after verification the service inserts the purchase's `Transaction` row (`type: 'mint'`, `status: 'PENDING_MINT'`, `txHash: pending_mint_<paymentTxHash>`, `paymentTxHash`). A duplicate key → 409 "Payment already used". This claim happens before any quota change or mint, so concurrent requests with one hash cannot both mint.
- **Order for paid events:** event lookup (404) → verify payment → claim → existing checks (sold out, not active, deadline, not on-chain) → quota decrement → mint. Every rejection after the claim leaves the row as `PENDING_MINT` and logs `[ADMIN_ALERT_PAID_NOT_MINTED]` with the payment hash, so the admin can refund.
- **Success:** the claim row is updated to `status: 'SUCCESS'`, `txHash` = mint hash, `tokenId`. If the listener already wrote a row for that mint hash (duplicate key), the claim row is deleted and `paymentTxHash` is put on the listener's row.
- **Mint failure:** the claim row stays `PENDING_MINT` (now traceable to the payment). Free events keep today's behavior unchanged.
- **Tests:** verification mismatch cases, missing hash on a paid event, free event without a hash, replay (409), sold-out-after-pay keeps `PENDING_MINT`, success updates the claim row, `payeeWallet` in event detail.

## Left to the builder
Exact error messages; whether verification helpers share code with the resale receipt checks (AUDIT-16 territory, not required).
