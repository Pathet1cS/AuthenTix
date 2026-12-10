'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  Database,
  ExternalLink,
  Loader2,
  RefreshCw,
  Server,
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

  if (!session) {
    return (
      <div className="min-h-screen pb-20 pt-8 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        {status === 'signing-in' ? (
          <LoadingState label="Signing in..." />
        ) : (
          <SignInRequired message="Sign in with an admin account to monitor sync health and transactions." />
        )}
      </div>
    );
  }

  if (session.role !== 'admin') {
    return (
      <div className="min-h-screen pb-20 pt-8 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        <RoleRequired roles="admin" />
      </div>
    );
  }

  return <AdminMonitor token={session.token} />;
}

function AdminMonitor({ token }: { token: string }) {
  const [typeFilter, setTypeFilter] = useState<TxType | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<TxStatus | 'all'>('all');
  const [page, setPage] = useState(1);
  const [fromBlock, setFromBlock] = useState('');
  const [resyncing, setResyncing] = useState(false);
  const [resyncMessage, setResyncMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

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
    (signal) => getAdminTransactions(token, { status: 'PENDING_MINT', limit: 5 }, signal),
    [token]
  );

  const copyText = (key: string, value: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const refreshAll = () => {
    sync.reload();
    txs.reload();
    pending.reload();
  };

  const handleResync = async (e: React.FormEvent) => {
    e.preventDefault();
    const block = Number(fromBlock);
    if (!Number.isInteger(block) || block < 0) {
      setResyncMessage({ ok: false, text: 'Enter a valid non-negative block number.' });
      return;
    }
    setResyncing(true);
    setResyncMessage(null);
    try {
      const res = await requestResync(token, block);
      setResyncMessage({
        ok: true,
        text: `Resync queued from block ${res.resyncFromBlock}. The listener picks it up on its next 30s tick.`,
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
  const pendingTotal = pending.data?.pagination.total ?? 0;
  const pendingRows = pending.data?.transactions ?? [];
  const isRefreshing = sync.loading || txs.loading || pending.loading;

  const listenerBadge: { label: string; variant: BadgeVariant } =
    sync.loading && !s
      ? { label: 'CHECKING', variant: 'neutral' }
      : !s || s.lastProcessedBlock === null
      ? { label: 'NOT STARTED', variant: 'warning' }
      : healthy
      ? { label: 'IN SYNC', variant: 'success' }
      : { label: `LAGGING (${behind} BLOCKS)`, variant: 'warning' };

  return (
    <div className="min-h-screen pb-20 pt-8 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto space-y-6">
      {/* Header Bar */}
      <div className="board-panel-strong p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#43cae8]">
              System Administration
            </span>
            <Badge variant={listenerBadge.variant} showDot={healthy}>
              {listenerBadge.label}
            </Badge>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold uppercase text-[#f7f6fa] tracking-tight">
            Sync Recovery &amp; Transaction Audit
          </h1>
          <p className="text-sm text-[#d4d2e3] max-w-2xl">
            Resolve paid-but-not-minted purchases, monitor the blockchain event listener, and audit all platform transactions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Link
            href="/organizer/dashboard"
            className="min-h-[40px] px-3.5 rounded-[2px] font-mono text-xs uppercase tracking-[0.06em] bg-[#07060c] border border-white/20 text-[#d4d2e3] hover:text-[#d8f658] hover:border-[#d8f658] inline-flex items-center transition-colors"
          >
            Organizer Studio
          </Link>
          <button
            type="button"
            onClick={refreshAll}
            disabled={isRefreshing}
            className="min-h-[40px] px-4 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#d8f658] hover:bg-[#c5e83a] text-[#07060c] disabled:opacity-50 inline-flex items-center gap-2 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh All
          </button>
        </div>
      </div>

      {/* PRIORITY 1: Paid-but-not-minted Triage Queue (PRD §13) */}
      {pendingTotal > 0 ? (
        <section
          aria-label="Action Required: Paid But Not Minted"
          className="rounded-[2px] bg-[#100e1b] border border-[#f87171]/60 p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/14 pb-3">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-5 h-5 text-[#f87171] shrink-0" aria-hidden="true" />
              <div>
                <h2 className="font-display text-base font-extrabold uppercase text-[#f87171]">
                  Action Required: {pendingTotal} Paid, Not Minted
                </h2>
                <p className="text-xs text-[#d4d2e3]">
                  Buyer ETH payment confirmed on-chain, but relayer minting did not complete. Verify payment hash and issue a manual mint or refund.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setStatusFilter('PENDING_MINT');
                setTypeFilter('all');
                setPage(1);
              }}
              className="min-h-[36px] px-3 rounded-[2px] font-mono text-[11px] font-semibold uppercase tracking-[0.06em] bg-[#f87171]/15 border border-[#f87171]/50 text-[#f87171] hover:bg-[#f87171]/25 shrink-0"
            >
              Filter Log to Pending ({pendingTotal})
            </button>
          </div>

          <div className="divide-y divide-white/14 border border-white/14 rounded-[2px] bg-[#07060c]">
            {pendingRows.map((tx) => (
              <div
                key={tx._id}
                className="p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs font-mono"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="warning">PENDING_MINT</Badge>
                    <span className="text-[#d8f658] font-semibold tabular-nums">
                      {tx.price > 0 ? `${formatEth(tx.price)} ETH` : 'Free'}
                    </span>
                    <span className="text-[#9d9bb5]">{formatDateTime(tx.timestamp)}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[#d4d2e3]">
                    <span className="text-[#9d9bb5]">Buyer:</span>
                    <span className="truncate">{tx.toWallet}</span>
                    <button
                      type="button"
                      onClick={() => copyText(`buyer-${tx._id}`, tx.toWallet)}
                      className="text-[#9d9bb5] hover:text-[#d8f658]"
                      aria-label="Copy buyer wallet"
                    >
                      {copiedKey === `buyer-${tx._id}` ? (
                        <Check className="w-3.5 h-3.5 text-[#4ade80]" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {tx.paymentTxHash && (
                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={explorerTxUrl(tx.paymentTxHash)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[2px] bg-[#100e1b] border border-[#fbbf24]/45 text-[#fbbf24] hover:underline"
                    >
                      Payment {shortAddress(tx.paymentTxHash)}
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                    <button
                      type="button"
                      onClick={() => copyText(`pay-${tx._id}`, tx.paymentTxHash!)}
                      className="p-1.5 rounded-[2px] bg-[#100e1b] border border-white/14 hover:border-[#d8f658] text-[#d4d2e3]"
                      aria-label="Copy payment transaction hash"
                    >
                      {copiedKey === `pay-${tx._id}` ? (
                        <Check className="w-3.5 h-3.5 text-[#4ade80]" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      ) : (
        <div className="board-panel px-5 py-3.5 flex items-center justify-between gap-3 font-mono text-xs">
          <div className="flex items-center gap-2 text-[#4ade80]">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>0 paid-but-not-minted purchases in queue.</span>
          </div>
          <span className="text-[#9d9bb5] hidden sm:inline">Mint failure queue clear</span>
        </div>
      )}

      {/* PRIORITY 2: Blockchain Listener Telemetry & Block Resync */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6" aria-label="Listener Sync and Recovery">
        <div className="lg:col-span-7 board-panel p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-white/14 pb-3">
            <h2 className="font-display text-base font-extrabold uppercase text-[#f7f6fa] flex items-center gap-2">
              <Server className="w-4 h-4 text-[#43cae8]" aria-hidden="true" /> Blockchain Event Listener
            </h2>
            <span className="font-mono text-[11px] text-[#9d9bb5]">
              {s?.lastSyncedAt ? `Last tick: ${formatDateTime(s.lastSyncedAt)}` : 'No sync recorded'}
            </span>
          </div>

          {sync.error ? (
            <ErrorState message={sync.error} onRetry={sync.reload} />
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-[2px] bg-[#07060c] border border-white/14">
                <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#9d9bb5] block">
                  Processed Block
                </span>
                <span className="font-mono text-lg font-semibold text-[#f7f6fa] tabular-nums block mt-1">
                  {s?.lastProcessedBlock?.toLocaleString() ?? 'N/A'}
                </span>
              </div>
              <div className="p-3.5 rounded-[2px] bg-[#07060c] border border-white/14">
                <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#9d9bb5] block">
                  Chain Head
                </span>
                <span className="font-mono text-lg font-semibold text-[#43cae8] tabular-nums block mt-1">
                  {s?.chainHead !== null && s?.chainHead !== undefined ? s.chainHead.toLocaleString() : 'Unreachable'}
                </span>
              </div>
              <div className="p-3.5 rounded-[2px] bg-[#07060c] border border-white/14">
                <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#9d9bb5] block">
                  Blocks Behind
                </span>
                <span
                  className={`font-mono text-lg font-semibold tabular-nums block mt-1 ${
                    behind !== null && behind >= 50 ? 'text-[#fbbf24]' : 'text-[#d8f658]'
                  }`}
                >
                  {behind === null ? 'N/A' : behind.toLocaleString()}
                </span>
              </div>
              <div className="p-3.5 rounded-[2px] bg-[#07060c] border border-white/14">
                <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#9d9bb5] block">
                  Queued Resync
                </span>
                <span className="font-mono text-lg font-semibold text-[#f7f6fa] tabular-nums block mt-1">
                  {s?.resyncFromBlock !== null && s?.resyncFromBlock !== undefined
                    ? `#${s.resyncFromBlock.toLocaleString()}`
                    : 'None'}
                </span>
              </div>
            </div>
          )}
        </div>

        <form onSubmit={handleResync} className="lg:col-span-5 board-panel p-6 space-y-4">
          <div className="border-b border-white/14 pb-3">
            <h2 className="font-display text-base font-extrabold uppercase text-[#f7f6fa] flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-[#d8f658]" aria-hidden="true" /> Resolve Sync Failure
            </h2>
          </div>
          <p className="text-xs text-[#d4d2e3]">
            Replay contract events into MongoDB from a specific block after an RPC outage or missed event.
          </p>

          <div className="flex flex-wrap gap-2">
            {s?.lastProcessedBlock !== null && s?.lastProcessedBlock !== undefined && (
              <button
                type="button"
                onClick={() => setFromBlock(String(Math.max(0, s.lastProcessedBlock! - 50)))}
                className="px-2.5 py-1 rounded-[2px] font-mono text-[11px] bg-[#07060c] border border-white/20 text-[#d4d2e3] hover:border-[#d8f658] hover:text-[#d8f658]"
              >
                Last 50 Blocks
              </button>
            )}
            {s?.chainHead !== null && s?.chainHead !== undefined && (
              <button
                type="button"
                onClick={() => setFromBlock(String(Math.max(0, s.chainHead! - 200)))}
                className="px-2.5 py-1 rounded-[2px] font-mono text-[11px] bg-[#07060c] border border-white/20 text-[#d4d2e3] hover:border-[#d8f658] hover:text-[#d8f658]"
              >
                Head - 200
              </button>
            )}
            <button
              type="button"
              onClick={() => setFromBlock('0')}
              className="px-2.5 py-1 rounded-[2px] font-mono text-[11px] bg-[#07060c] border border-white/20 text-[#d4d2e3] hover:border-[#d8f658] hover:text-[#d8f658]"
            >
              From Deploy Block
            </button>
          </div>

          <div className="flex gap-2.5">
            <label htmlFor="resync-block-input" className="sr-only">
              From block number
            </label>
            <input
              id="resync-block-input"
              type="number"
              min="0"
              step="1"
              value={fromBlock}
              onChange={(e) => setFromBlock(e.target.value)}
              placeholder="Block number"
              className="flex-1 h-11 px-3.5 rounded-[2px] bg-[#07060c] border border-white/20 font-mono text-sm text-[#f7f6fa] placeholder-[#9d9bb5] focus:outline-none focus:border-[#d8f658]"
            />
            <button
              type="submit"
              disabled={resyncing}
              className="min-h-[44px] px-4 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#d8f658] hover:bg-[#c5e83a] text-[#07060c] disabled:opacity-50 inline-flex items-center justify-center gap-2 shrink-0"
            >
              {resyncing && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              Queue Resync
            </button>
          </div>

          {resyncMessage && (
            <p role="status" className={`font-mono text-xs ${resyncMessage.ok ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>
              {resyncMessage.text}
            </p>
          )}
        </form>
      </section>

      {/* PRIORITY 3: Platform Transaction Audit Log */}
      <section className="board-panel p-6 space-y-5" aria-label="Transaction Audit Log">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <h2 className="font-display text-lg font-extrabold uppercase text-[#f7f6fa] flex items-center gap-2">
            <Database className="w-4 h-4 text-[#43cae8]" aria-hidden="true" /> Transaction Audit Log
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
              {TYPE_TABS.map((tab) => (
                <button
                  type="button"
                  key={tab.id}
                  aria-pressed={typeFilter === tab.id}
                  onClick={() => {
                    setTypeFilter(tab.id);
                    setPage(1);
                  }}
                  className={`min-h-[34px] px-3 rounded-[2px] border uppercase tracking-[0.06em] ${
                    typeFilter === tab.id
                      ? 'bg-[#d8f658] text-[#07060c] border-[#d8f658] font-semibold'
                      : 'bg-[#07060c] text-[#d4d2e3] border-white/14 hover:border-white/30'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <label htmlFor="admin-status-filter" className="sr-only">
              Filter by transaction status
            </label>
            <select
              id="admin-status-filter"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as TxStatus | 'all');
                setPage(1);
              }}
              className="h-[34px] px-3 rounded-[2px] bg-[#07060c] border border-white/20 font-mono text-xs text-[#f7f6fa]"
            >
              <option value="all" className="bg-[#100e1b]">All statuses</option>
              <option value="SUCCESS" className="bg-[#100e1b]">Success</option>
              <option value="PENDING_MINT" className="bg-[#100e1b]">Pending mint</option>
              <option value="FAILED" className="bg-[#100e1b]">Failed</option>
            </select>
          </div>
        </div>

        {txs.loading && !txs.data ? (
          <LoadingState label="Loading transactions..." />
        ) : txs.error ? (
          <ErrorState message={txs.error} onRetry={txs.reload} />
        ) : !txs.data || txs.data.transactions.length === 0 ? (
          <p className="font-mono text-xs text-[#9d9bb5] py-6 text-center">No transactions match this filter.</p>
        ) : (
          <>
            <div className="overflow-x-auto border border-white/14 rounded-[2px]">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left font-mono text-[11px] uppercase tracking-[0.06em] text-[#9d9bb5] bg-[#0b0913] border-b border-white/14">
                    <th className="py-3 px-4 font-semibold">Time</th>
                    <th className="py-3 px-4 font-semibold">Type</th>
                    <th className="py-3 px-4 font-semibold">Token</th>
                    <th className="py-3 px-4 font-semibold">From -&gt; To</th>
                    <th className="py-3 px-4 font-semibold">Price</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold">Tx</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/14">
                  {txs.data.transactions.map((tx) => (
                    <tr key={tx._id} className="text-[#f7f6fa] hover:bg-[#171426]">
                      <td className="py-3 px-4 whitespace-nowrap font-mono text-[#9d9bb5]">{formatDateTime(tx.timestamp)}</td>
                      <td className="py-3 px-4 font-mono uppercase font-semibold">{tx.type}</td>
                      <td className="py-3 px-4 font-mono text-[#d8f658]">{tx.tokenId === '0' ? '-' : `#${tx.tokenId}`}</td>
                      <td className="py-3 px-4 font-mono whitespace-nowrap text-[#d4d2e3]">
                        {shortAddress(tx.fromWallet)} -&gt; {shortAddress(tx.toWallet)}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums">{tx.price > 0 ? `${formatEth(tx.price)} ETH` : '-'}</td>
                      <td className="py-3 px-4">
                        <Badge variant={STATUS_BADGE[tx.status]} className="text-[10px]">
                          {tx.status}
                        </Badge>
                        {tx.paymentTxHash && (
                          <a
                            href={explorerTxUrl(tx.paymentTxHash)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block text-[10px] text-[#fbbf24] hover:underline mt-1 font-mono"
                          >
                            payment {shortAddress(tx.paymentTxHash)}
                          </a>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {isRealTxHash(tx.txHash) ? (
                          <div className="inline-flex items-center gap-1.5">
                            <a
                              href={explorerTxUrl(tx.txHash)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[#43cae8] hover:underline font-mono"
                            >
                              {shortAddress(tx.txHash)} <ExternalLink className="w-3 h-3" aria-hidden="true" />
                            </a>
                            <button
                              type="button"
                              onClick={() => copyText(`tx-${tx._id}`, tx.txHash)}
                              className="text-[#9d9bb5] hover:text-[#d8f658]"
                              aria-label="Copy transaction hash"
                            >
                              {copiedKey === `tx-${tx._id}` ? (
                                <Check className="w-3 h-3 text-[#4ade80]" aria-hidden="true" />
                              ) : (
                                <Copy className="w-3 h-3" aria-hidden="true" />
                              )}
                            </button>
                          </div>
                        ) : (
                          <span className="font-mono text-[#9d9bb5]">none</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between font-mono text-xs text-[#9d9bb5]">
              <span>
                {txs.data.pagination.total.toLocaleString()} transactions · page {txs.data.pagination.page} of{' '}
                {txs.data.pagination.totalPages}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1}
                  className="w-9 h-9 rounded-[2px] bg-[#07060c] border border-white/20 inline-flex items-center justify-center disabled:opacity-40"
                  aria-label="Previous page"
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setPage((p) => p + 1)}
                  disabled={page >= txs.data.pagination.totalPages}
                  className="w-9 h-9 rounded-[2px] bg-[#07060c] border border-white/20 inline-flex items-center justify-center disabled:opacity-40"
                  aria-label="Next page"
                >
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
