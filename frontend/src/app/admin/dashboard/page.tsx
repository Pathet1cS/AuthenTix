'use client';

import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Database,
  ExternalLink,
  Layers,
  Loader2,
  RefreshCw,
  Server,
  ShieldAlert,
} from 'lucide-react';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { useAuth } from '@/components/auth/AuthProvider';
import { ErrorState, LoadingState, RoleRequired, SignInRequired } from '@/components/ui/PageState';
import { getAdminTransactions, getSyncStatus, requestResync } from '@/lib/api/endpoints';
import type { TxStatus, TxType } from '@/lib/api/types';
import { useApiData } from '@/lib/useApiData';
import { errorMessage, explorerTxUrl, formatDateTime, formatEth, isRealTxHash, shortAddress } from '@/lib/format';

const TYPE_TABS: { id: TxType | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'mint', label: 'Mint' },
  { id: 'transfer', label: 'Transfer' },
  { id: 'resell', label: 'Resale' },
  { id: 'redeem', label: 'Check-in' },
];

const STATUS_BADGE: Record<TxStatus, BadgeVariant> = {
  SUCCESS: 'success',
  PENDING_MINT: 'warning',
  FAILED: 'danger',
};

const PAGE_SIZE = 20;

export default function AdminDashboardPage() {
  const { session, status } = useAuth();

  let body: React.ReactNode;
  if (!session) {
    body =
      status === 'signing-in' ? <LoadingState label="Signing in…" /> : <SignInRequired message="Sign in with an admin account." />;
  } else if (session.role !== 'admin') {
    body = <RoleRequired roles="admin" />;
  } else {
    body = <AdminMonitor token={session.token} />;
  }

  return (
    <div className="min-h-screen pb-20 pt-8 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto space-y-8">
      <div className="pb-6 border-b border-gray-800/80">
        <div className="flex items-center gap-2 text-xs font-mono text-violet-400 mb-1.5">
          <ShieldAlert className="w-3.5 h-3.5" /> ADMIN MONITOR
        </div>
        <h1 className="text-3xl sm:text-4xl font-black text-white tracking-tight">Platform Monitoring</h1>
        <p className="text-gray-400 text-sm mt-1 max-w-2xl">
          Blockchain listener sync, transaction log, and paid-but-not-minted purchases that need a manual mint or refund.
        </p>
      </div>
      {body}
    </div>
  );
}

function AdminMonitor({ token }: { token: string }) {
  const [typeFilter, setTypeFilter] = useState<TxType | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<TxStatus | 'all'>('all');
  const [page, setPage] = useState(1);
  const [fromBlock, setFromBlock] = useState('');
  const [resyncing, setResyncing] = useState(false);
  const [resyncMessage, setResyncMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const sync = useApiData((signal) => getSyncStatus(token, signal), [token]);
  const txs = useApiData(
    (signal) =>
      getAdminTransactions(
        token,
        {
          type: typeFilter === 'all' ? undefined : typeFilter,
          status: statusFilter === 'all' ? undefined : statusFilter,
          page,
          limit: PAGE_SIZE,
        },
        signal
      ),
    [token, typeFilter, statusFilter, page]
  );
  const pending = useApiData(
    (signal) => getAdminTransactions(token, { status: 'PENDING_MINT', limit: 1 }, signal),
    [token]
  );

  const handleResync = async (e: React.FormEvent) => {
    e.preventDefault();
    const block = Number(fromBlock);
    if (!Number.isInteger(block) || block < 0) {
      setResyncMessage({ ok: false, text: 'Enter a block number (0 or more)' });
      return;
    }
    setResyncing(true);
    setResyncMessage(null);
    try {
      const res = await requestResync(token, block);
      setResyncMessage({
        ok: true,
        text: `Resync queued from block ${res.resyncFromBlock}. The listener picks it up within 30 seconds.`,
      });
      setFromBlock('');
      sync.reload();
    } catch (err) {
      setResyncMessage({ ok: false, text: errorMessage(err, 'Resync request failed') });
    } finally {
      setResyncing(false);
    }
  };

  const s = sync.data;
  const behind = s?.blocksBehind ?? null;
  const healthy = behind !== null && behind < 50;
  const pendingCount = pending.data?.pagination.total ?? 0;

  return (
    <div className="space-y-8">
      {/* Sync status */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
        <StatTile
          icon={<Server className="w-4 h-4" />}
          label="Listener status"
          value={sync.loading && !s ? '…' : !s || s.lastProcessedBlock === null ? 'Not started' : healthy ? 'In sync' : 'Lagging'}
          sub={s?.lastSyncedAt ? `Last tick ${formatDateTime(s.lastSyncedAt)}` : 'No sync recorded'}
          tone={!s || s.lastProcessedBlock === null ? 'warning' : healthy ? 'ok' : 'warning'}
        />
        <StatTile
          icon={<Layers className="w-4 h-4" />}
          label="Last processed block"
          value={s?.lastProcessedBlock?.toLocaleString() ?? '—'}
          sub={s?.chainHead !== null && s?.chainHead !== undefined ? `Chain head ${s.chainHead.toLocaleString()}` : 'Chain RPC unreachable'}
        />
        <StatTile
          icon={<Activity className="w-4 h-4" />}
          label="Blocks behind"
          value={behind === null ? '—' : behind.toLocaleString()}
          sub={s?.resyncFromBlock !== null && s?.resyncFromBlock !== undefined ? `Resync pending from ${s.resyncFromBlock}` : 'No resync pending'}
          tone={behind !== null && behind >= 50 ? 'warning' : 'ok'}
        />
        <StatTile
          icon={<AlertTriangle className="w-4 h-4" />}
          label="Paid, not minted"
          value={pendingCount.toLocaleString()}
          sub="Needs a manual mint or refund"
          tone={pendingCount > 0 ? 'danger' : 'ok'}
          onClick={() => {
            setStatusFilter('PENDING_MINT');
            setTypeFilter('all');
            setPage(1);
          }}
        />
      </div>
      {sync.error && <ErrorState message={sync.error} onRetry={sync.reload} />}

      {/* Resync */}
      <form onSubmit={handleResync} className="rounded-3xl bg-[#0B0F17] border border-gray-800 p-6 space-y-3">
        <h2 className="text-base font-bold text-white flex items-center gap-2">
          <RefreshCw className="w-4 h-4 text-violet-400" /> Manual resync
        </h2>
        <p className="text-xs text-gray-400">
          Replays contract events from a block into MongoDB. Use it after an RPC outage or a missed event. Blocks before
          the contract deployment are skipped.
        </p>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="number"
            min="0"
            step="1"
            value={fromBlock}
            onChange={(e) => setFromBlock(e.target.value)}
            placeholder="From block"
            className="flex-1 px-4 py-2.5 rounded-xl bg-gray-900 border border-gray-800 text-sm text-white focus:outline-none focus:border-violet-500/60"
          />
          <button
            type="submit"
            disabled={resyncing}
            className="px-5 py-2.5 rounded-xl text-xs font-bold bg-violet-500 hover:bg-violet-400 text-black disabled:opacity-50 inline-flex items-center justify-center gap-2"
          >
            {resyncing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Request Resync
          </button>
          <button
            type="button"
            onClick={() => {
              sync.reload();
              txs.reload();
              pending.reload();
            }}
            className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-gray-900 border border-gray-800 text-gray-300 inline-flex items-center justify-center gap-2"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
        {resyncMessage && (
          <p className={`text-xs ${resyncMessage.ok ? 'text-emerald-400' : 'text-rose-400'}`}>{resyncMessage.text}</p>
        )}
      </form>

      {/* Transactions */}
      <div className="rounded-3xl bg-[#0B0F17] border border-gray-800 p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <Database className="w-5 h-5 text-emerald-400" /> Transaction log
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 bg-gray-900/80 p-1 rounded-xl border border-gray-800 text-xs">
              {TYPE_TABS.map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => {
                    setTypeFilter(tab.id);
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-lg ${
                    typeFilter === tab.id ? 'bg-emerald-500 text-gray-950 font-bold' : 'text-gray-400 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as TxStatus | 'all');
                setPage(1);
              }}
              className="px-3 py-2 rounded-xl bg-gray-900 border border-gray-800 text-xs text-white"
            >
              <option value="all">All statuses</option>
              <option value="SUCCESS">Success</option>
              <option value="PENDING_MINT">Pending mint</option>
              <option value="FAILED">Failed</option>
            </select>
          </div>
        </div>

        {txs.loading && !txs.data ? (
          <LoadingState label="Loading transactions…" />
        ) : txs.error ? (
          <ErrorState message={txs.error} onRetry={txs.reload} />
        ) : !txs.data || txs.data.transactions.length === 0 ? (
          <p className="text-sm text-gray-400 py-6 text-center">No transactions match this filter.</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-gray-400 border-b border-gray-800">
                    <th className="py-2 pr-4 font-semibold">Time</th>
                    <th className="py-2 pr-4 font-semibold">Type</th>
                    <th className="py-2 pr-4 font-semibold">Token</th>
                    <th className="py-2 pr-4 font-semibold">From → To</th>
                    <th className="py-2 pr-4 font-semibold">Price</th>
                    <th className="py-2 pr-4 font-semibold">Status</th>
                    <th className="py-2 font-semibold">Tx</th>
                  </tr>
                </thead>
                <tbody>
                  {txs.data.transactions.map((tx) => (
                    <tr key={tx._id} className="border-b border-gray-800/60 text-gray-200">
                      <td className="py-2.5 pr-4 whitespace-nowrap font-mono text-gray-400">{formatDateTime(tx.timestamp)}</td>
                      <td className="py-2.5 pr-4 uppercase font-semibold">{tx.type}</td>
                      <td className="py-2.5 pr-4 font-mono">{tx.tokenId === '0' ? '—' : `#${tx.tokenId}`}</td>
                      <td className="py-2.5 pr-4 font-mono whitespace-nowrap">
                        {shortAddress(tx.fromWallet)} → {shortAddress(tx.toWallet)}
                      </td>
                      <td className="py-2.5 pr-4 font-mono">{tx.price > 0 ? `${formatEth(tx.price)} ETH` : '—'}</td>
                      <td className="py-2.5 pr-4">
                        <Badge variant={STATUS_BADGE[tx.status]} className="text-[10px]">
                          {tx.status}
                        </Badge>
                        {tx.paymentTxHash && (
                          <a
                            href={explorerTxUrl(tx.paymentTxHash)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block text-[10px] text-amber-400 hover:underline mt-1 font-mono"
                          >
                            payment {shortAddress(tx.paymentTxHash)}
                          </a>
                        )}
                      </td>
                      <td className="py-2.5">
                        {isRealTxHash(tx.txHash) ? (
                          <a
                            href={explorerTxUrl(tx.txHash)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-cyan-400 hover:underline font-mono"
                          >
                            {shortAddress(tx.txHash)} <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          <span className="text-gray-500">none</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between text-xs text-gray-400">
              <span>
                {txs.data.pagination.total.toLocaleString()} transactions • page {txs.data.pagination.page} of{' '}
                {txs.data.pagination.totalPages}
              </span>
              <div className="flex gap-2">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1}
                  className="p-2 rounded-lg bg-gray-900 border border-gray-800 disabled:opacity-40"
                  aria-label="Previous page"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setPage((p) => p + 1)}
                  disabled={page >= txs.data.pagination.totalPages}
                  className="p-2 rounded-lg bg-gray-900 border border-gray-800 disabled:opacity-40"
                  aria-label="Next page"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

const TONES = {
  ok: 'border-gray-800 text-emerald-400',
  warning: 'border-amber-500/40 text-amber-400',
  danger: 'border-rose-500/40 text-rose-400',
};

function StatTile({
  icon,
  label,
  value,
  sub,
  tone = 'ok',
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
  tone?: keyof typeof TONES;
  onClick?: () => void;
}) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      onClick={onClick}
      className={`text-left rounded-2xl bg-[#0B0F17] border p-5 space-y-2 ${TONES[tone]} ${onClick ? 'hover:bg-gray-900/80' : ''}`}
    >
      <div className="flex items-center justify-between text-xs font-semibold text-gray-400 uppercase tracking-wider">
        {label}
        {icon}
      </div>
      <p className="text-2xl font-black font-mono text-white">{value}</p>
      <p className="text-[11px] text-gray-400">{sub}</p>
    </Tag>
  );
}
