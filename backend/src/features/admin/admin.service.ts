import { env } from '@/config/env';
import { Transaction } from '@/shared/models/transaction.model';
import { SyncState } from '@/shared/models/syncState.model';
import { blockchainService } from '@/shared/services/blockchain.service';
import { AdminTransactionsQuery } from './admin.validation';

export async function getAdminTransactionsService(query: AdminTransactionsQuery) {
  const { type, status, page, limit } = query;
  const filter = { ...(type && { type }), ...(status && { status }) };

  const [transactions, total] = await Promise.all([
    Transaction.find(filter)
      .sort({ timestamp: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Transaction.countDocuments(filter),
  ]);

  return {
    transactions,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  };
}

export async function getSyncStatusService() {
  const [syncState, chainHead] = await Promise.all([
    SyncState.findOne({}),
    // An RPC outage is exactly when the admin opens this page; report what MongoDB knows.
    blockchainService.getBlockNumber().catch(() => null),
  ]);
  const lastProcessedBlock = syncState?.lastProcessedBlock ?? null;

  return {
    lastProcessedBlock,
    lastSyncedAt: syncState?.updatedAt ?? null,
    chainHead,
    blocksBehind:
      chainHead !== null && lastProcessedBlock !== null ? chainHead - lastProcessedBlock : null,
    resyncFromBlock: syncState?.resyncFromBlock ?? null,
  };
}

/** The running listener picks this up on its next tick (ListenerService.tick). */
export async function requestResyncService(fromBlock: number) {
  // Nothing exists before deployment; replaying from 0 would be tens of thousands of empty RPC batches.
  const resyncFromBlock = Math.max(fromBlock, env.CONTRACT_DEPLOYMENT_BLOCK);
  // timestamps: false — updatedAt is the listener liveness signal (lastSyncedAt); a request must not refresh it.
  await SyncState.findOneAndUpdate({}, { resyncFromBlock }, { upsert: true, timestamps: false });
  return { resyncFromBlock };
}
