# TASK-BE-13: Organizer Analytics API — Design

**Intent:** PRD §5 Organizer "View event analytics". Gives the organizer dashboard (FE-07, currently hard-coded `ORGANIZER_EVENTS` / `RECENT_CHECKINS`) real numbers.

**Goals:** `GET /api/organizer/analytics` (`organizer`/`admin`) returning the caller's events with tickets sold, remaining quota, revenue, attendance rate, plus recent check-ins.

**Non-goals:** frontend wiring, resale royalties, platform-wide admin view, fixing the listener mint-price overwrite (separate bug).

## Approaches
- **Sum `mint` Transaction prices for revenue** — rejected: the listener upserts mint txs with `price: 0` (`ticketMinted.handler.ts`), wiping the API-recorded price.
- **Use `totalCapacity - remainingQuota` for sold** — rejected: both the purchase API and listener decrement `remainingQuota`, so it can double count.
- **Chosen:** count `Ticket` docs per event (one aggregate), revenue = `ticketsSold × ticketPrice` (expected primary revenue; no payment is collected until BE-15).

## Design
- New `features/organizer/` (routes, controller, service, test), mounted at `/api/organizer`, guarded by `authenticateJWT` + `authorizeRole('organizer', 'admin')`.
- Events: `Event.find({ organizerId: req.user.userId })` — admins see their own events only.
- `Ticket.aggregate` grouped by `eventId` → `ticketsSold` (count), `checkedIn` (sum of `isUsed`).
- `attendanceRate = checkedIn / ticketsSold`, `0` when nothing sold.
- Recent check-ins: latest 10 `isUsed` tickets by `usedAt`, joined to the `redeem` Transaction for `txHash` (empty string if none).
- Response:
  ```
  { totals: { events, ticketsSold, revenue, checkedIn, attendanceRate },
    events: [{ id, name, status, eventDate, posterCID, ticketPrice, totalCapacity, remainingQuota, ticketsSold, revenue, checkedIn, attendanceRate }],
    recentCheckIns: [{ tokenId, eventId, eventName, wallet, usedAt, txHash }] }
  ```
- Tests: 401 without token, 403 for buyer, empty state, per-event math + totals, other organizers' events excluded, check-in ordering + txHash.
