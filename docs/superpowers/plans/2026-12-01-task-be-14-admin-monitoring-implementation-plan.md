# TASK-BE-14 Admin Monitoring Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admin-only transaction log, listener sync status, and a resync request the running listener executes.

**Architecture:** New `features/admin/` (routes → controller → service, zod validation) mounted at `/api/admin`. `SyncState` gains `resyncFromBlock`. `ListenerService` gains a 30s tick that executes resync requests and runs a regular catch-up.

**Tech Stack:** Express 4, Mongoose 8, zod, ethers 6, Jest + supertest + mongodb-memory-server.

**Spec:** `docs/superpowers/specs/2026-12-01-task-be-14-admin-monitoring-design.md`

## Global Constraints
- Every admin route: `authenticateJWT` then `authorizeRole('admin')` (re-reads the stored role).
- Responses through `sendSuccess`; errors through `createError(message, status)`.
- Tick interval 30_000 ms; resync `fromBlock` clamped to `>= env.CONTRACT_DEPLOYMENT_BLOCK`.

## Review Focus
- RPC down → `GET /sync-status` still returns 200 with `chainHead: null`, `blocksBehind: null`.
- No `SyncState` row yet → status returns `lastProcessedBlock: null`, `lastSyncedAt: null`; resync upserts the row.
- A new resync request arriving during a replay is not cleared by the finishing replay.
- A replay that throws leaves the request in place.
- Organizer / buyer tokens → 403 on all three routes.

---

### Task 1: Admin API (transactions, sync-status, resync request)

**Files:**
- Modify: `backend/src/shared/models/syncState.model.ts` (add `resyncFromBlock: number | null`, default `null`)
- Modify: `backend/src/shared/services/blockchain.service.ts` (add `getBlockNumber(): Promise<number>`)
- Create: `backend/src/features/admin/admin.validation.ts`, `admin.service.ts`, `admin.controller.ts`, `admin.routes.ts`
- Modify: `backend/src/app.ts` (mount `/api/admin`)
- Test: `backend/src/features/admin/admin.test.ts`

**Interfaces:**
- Produces: `SyncState.resyncFromBlock` (Task 2 reads/clears it).
- `getAdminTransactionsService({ type?, status?, page, limit })` → `{ transactions, pagination: { page, limit, total, totalPages } }`
- `getSyncStatusService()` → `{ lastProcessedBlock, lastSyncedAt, chainHead, blocksBehind, resyncFromBlock }`
- `requestResyncService(fromBlock: number)` → `{ resyncFromBlock }`

- [ ] Tests: 401 without token, 403 for organizer; filters by `type`/`status`, newest first, paginates; invalid `status` → 400; sync-status math (`blocksBehind = chainHead - lastProcessedBlock`), RPC rejection → nulls, empty DB → nulls; resync stores clamped value, returns 202, rejects negative / non-int → 400.
- [ ] Run, see fail; implement; run `npx jest src/features/admin`, see pass; commit.

### Task 2: Listener tick (execute resync, periodic catch-up)

**Files:**
- Modify: `backend/src/features/listener/listener.service.ts`
- Test: `backend/src/features/listener/listener.service.test.ts`

**Interfaces:**
- Consumes: `SyncState.resyncFromBlock`.
- Extract `replayRange(first: number, to: number, saveCheckpoint: boolean)` from `catchUpFromLastCheckpoint` (unchanged behavior for catch-up).
- `tick(): Promise<void>` (private, tests call via `(service as any).tick()`); `setInterval(..., 30_000).unref()` in `start()`, cleared in `stop()`; re-entry guarded by a `ticking` flag; errors logged, never thrown.

- [ ] Tests: with `resyncFromBlock: 20`, checkpoint 100, head 110 → `queryFilter` called from 20, request cleared, checkpoint ends at 110 (catch-up 101..110 still runs); replay throws → request still 20; request changed to 5 mid-replay → stays 5; no request → only the catch-up range is queried.
- [ ] Run, see fail; implement; run `npx jest src/features/listener`, see pass; full `npm test`; commit.

### Task 3: Docs
- [ ] Mark BE-14 `[x]` in `TODO.md`; add a BE-14 entry to `MEMORYBANK.md`; add the resync section to `backend/README-LISTENER.md`; commit.
