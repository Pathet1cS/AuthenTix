# TASK-BE-14: Admin Monitoring API — Design

## Why
PRD §5 gives the admin "Monitor transactions" and "Resolve synchronization failures", but §9 defines no API. Today a `PENDING_MINT`/`FAILED` row is invisible, a stalled listener goes unnoticed, and the admin dashboard's "Trigger Resync" button is fake.

## Goals / non-goals
- Goals: admin-only transaction log, listener sync status, a resync trigger that works without restarting the listener.
- Non-goals: frontend wiring, manual re-mint/refund of `PENDING_MINT` (needs AUDIT-09 fields first), block numbers in the log (`Transaction` has none).

## Approaches considered
- A. Status only plus a runbook (stop listener, edit `SyncState`, restart). Least code; the dashboard button stays fake.
- B. Rewind endpoint plus manual restart. The running listener's `$max` checkpoint undoes a rewind within 30s, so it needs a "listener stopped" guard, and still needs a process restart.
- **C. (chosen, Claude's call, approved by the user)** API stores a resync request; the running listener picks it up on a 30s tick and replays. No restart.

## Design
Routes in `backend/src/features/admin/`, all `authenticateJWT` + `authorizeRole('admin')`:

- `GET /api/admin/transactions?type=&status=&page=&limit=` — `type` ∈ mint|transfer|resell|redeem, `status` ∈ SUCCESS|PENDING_MINT|FAILED, newest `timestamp` first, `{ transactions, pagination }` like `GET /api/tickets/my`.
- `GET /api/admin/sync-status` → `{ lastProcessedBlock, lastSyncedAt, chainHead, blocksBehind, resyncFromBlock }`. `chainHead` from `blockchainService.getBlockNumber()`; if the RPC fails, `chainHead`/`blocksBehind` are `null` (status still useful).
- `POST /api/admin/sync/resync { fromBlock }` → 202 `{ resyncFromBlock }`. `fromBlock` is a non-negative int, clamped up to `CONTRACT_DEPLOYMENT_BLOCK`. Last request wins.

Model: `SyncState.resyncFromBlock: number | null` (default `null`).

Listener (`ListenerService`), a `setInterval` tick every 30s after `start()`, skipped while a previous tick runs, cleared in `stop()`:
1. If `resyncFromBlock` is set: replay `fromBlock..head` **without moving the checkpoint**, then clear the request only if it still holds the same value (a newer request survives). On failure the request stays and is retried next tick. After success, reset `lowestFailedBlock` if the replay covered it.
2. Run `catchUpFromLastCheckpoint()`. This keeps `lastProcessedBlock` near the head even when no events fire (otherwise `blocksBehind` grows in quiet periods and looks like an outage), refreshes `updatedAt` as a liveness signal, and re-covers any live event that failed.

Replay reuses the existing batch loop, extracted into `replayRange(from, to, saveCheckpoint)`. Handlers are already idempotent, so double processing is safe.

## Left to the builder
Test layout, exact log lines.
