# TASK-BE-13 Organizer Analytics Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `GET /api/organizer/analytics` returning the caller's events with sales, revenue, attendance, and recent check-ins.

**Architecture:** New `backend/src/features/organizer/` feature (routes → controller → service) mirroring `features/events/`. The service reads `Event`, aggregates `Ticket` by `eventId`, and joins recent used tickets to `redeem` `Transaction`s.

**Tech Stack:** Express, Mongoose, Jest + supertest + mongodb-memory-server (`@/shared/models/__tests__/setup`).

**Spec:** `docs/superpowers/specs/2026-12-01-task-be-13-organizer-analytics-design.md`

## Global Constraints

- Guard: `authenticateJWT` + `authorizeRole('organizer', 'admin')`.
- Events scoped by `organizerId = req.user.userId` (admins included, own events only).
- `ticketsSold` = count of `Ticket` docs; never `totalCapacity - remainingQuota`.
- `revenue = ticketsSold × ticketPrice`; never sum `Transaction.price`.
- `attendanceRate = checkedIn / ticketsSold`, `0` when `ticketsSold = 0`.
- Recent check-ins: max 10, newest `usedAt` first.
- Responses via `sendSuccess`; errors via `next(err)`.

## Review Focus

- Organizer with no events → 200 with zeroed totals and empty arrays (no divide-by-zero / NaN).
- Event with tickets but none used → `attendanceRate: 0`, not NaN.
- Another organizer's events/tickets must never leak into totals or check-ins.
- Used ticket with no `redeem` Transaction yet (listener lag) → check-in still listed with `txHash: ''`.
- `userId` in JWT is not a valid ObjectId → must not 500 with a CastError leak (`authenticateJWT` only issues tokens with real ids, so accept: covered by existing JWT trust; no test).

---

### Task 1: Organizer analytics endpoint

**Files:**
- Create: `backend/src/features/organizer/organizer.service.ts`
- Create: `backend/src/features/organizer/organizer.controller.ts`
- Create: `backend/src/features/organizer/organizer.routes.ts`
- Modify: `backend/src/app.ts` (mount `app.use('/api/organizer', organizerRouter)` after tickets)
- Modify: `TODO.md` (tick TASK-BE-13)
- Test: `backend/src/features/organizer/organizer.routes.test.ts`

**Interfaces:**
- Produces: `getOrganizerAnalyticsService(organizerId: string): Promise<OrganizerAnalytics>`; `getOrganizerAnalyticsController(req, res, next)`; `organizerRouter` with `GET /analytics`.
- `OrganizerAnalytics` = `{ totals: { events, ticketsSold, revenue, checkedIn, attendanceRate }, events: EventAnalytics[], recentCheckIns: CheckIn[] }`
- `EventAnalytics` = `{ id, name, status, eventDate, posterCID, ticketPrice, totalCapacity, remainingQuota, ticketsSold, revenue, checkedIn, attendanceRate }`
- `CheckIn` = `{ tokenId, eventId, eventName, wallet, usedAt, txHash }`

- [ ] **Step 1: Write failing route tests** (copy env/blockchain/ipfs mocks + DB setup from `events.routes.test.ts`)

  - `401` without `Authorization`.
  - `403` with a buyer token.
  - Organizer with no events → `200`, `totals` all `0`, `events: []`, `recentCheckIns: []`.
  - Organizer A: event E1 (`ticketPrice: 0.1`), 3 tickets, 1 used; event E2 (`ticketPrice: 0.5`), 0 tickets. Organizer B: event E3 with 2 tickets, both used.
    Expect for A: E1 `ticketsSold 3, revenue ≈ 0.3, checkedIn 1, attendanceRate ≈ 1/3`; E2 `ticketsSold 0, revenue 0, attendanceRate 0`; `totals.events 2, ticketsSold 3, checkedIn 1, attendanceRate ≈ 1/3`; nothing from E3 appears.
  - Check-ins: two used tickets in A's events with `usedAt` t1 < t2, one with a `redeem` Transaction (`txHash '0xredeem'`), one without → `recentCheckIns[0]` is the t2 ticket; the one with the tx has `txHash '0xredeem'`, the other `''`; each has `eventName`.
  - Admin token for a user owning one event → `200` with that event.

- [ ] **Step 2: Run** `cd backend && npx jest src/features/organizer` → FAIL (module not found).

- [ ] **Step 3: Implement service** — `Event.find({ organizerId }).lean()`; `Ticket.aggregate([{ $match: { eventId: { $in: ids } } }, { $group: { _id: '$eventId', ticketsSold: { $sum: 1 }, checkedIn: { $sum: { $cond: ['$isUsed', 1, 0] } } } }])`; `Ticket.find({ eventId: { $in: ids }, isUsed: true }).sort({ usedAt: -1 }).limit(10)`; `Transaction.find({ type: 'redeem', tokenId: { $in: tokenIds } })` mapped by tokenId. Totals' `attendanceRate` uses summed counts, not an average of rates.

- [ ] **Step 4: Implement controller + routes + mount**, controller pulls `req.user!.userId` like `createEventController` (send 401 if missing).

- [ ] **Step 5: Run** `cd backend && npx jest src/features/organizer` → PASS; then `npx jest` and `npx tsc --noEmit` → all green.

- [ ] **Step 6: Tick TASK-BE-13 in `TODO.md`, commit**

```bash
git add backend/src/features/organizer backend/src/app.ts TODO.md docs/superpowers
git commit -m "feat(backend): add organizer analytics endpoint (TASK-BE-13)"
```
