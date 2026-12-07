"use client";

import React, { useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  ChevronLeft,
  QrCode,
  Sparkles,
  ShieldCheck,
  Tag,
  Copy,
  Check,
  ExternalLink,
  MapPin,
  Calendar,
  Layers,
  ArrowRightLeft,
  Clock,
  CheckCircle2,
  DollarSign,
  AlertCircle,
  Loader2,
  XCircle,
} from "lucide-react";
import { useActiveAccount } from "thirdweb/react";
import { DynamicQRModal } from "@/components/tickets/DynamicQRModal";
import { useAuth } from "@/components/auth/AuthProvider";
import { ErrorState, LoadingState, Poster, SignInRequired } from "@/components/ui/PageState";
import {
  cancelResaleListing,
  createResaleListing,
  getAllMyTickets,
  getTicketHistory,
} from "@/lib/api/endpoints";
import type { ApiHistoryItem } from "@/lib/api/types";
import { cancelListingOnChain, createListingOnChain } from "@/lib/chain";
import { resalePriceError, toTicketView, type TicketView } from "@/lib/views";
import { useApiData } from "@/lib/useApiData";
import {
  errorMessage,
  explorerTxUrl,
  formatDateTime,
  formatEth,
  ipfsToHttp,
  isRealTxHash,
  ZERO_ADDRESS,
} from "@/lib/format";

interface PageProps {
  params: Promise<{ id: string }> | { id: string };
}

export default function TicketDetailPage({ params }: PageProps) {
  const resolvedParams = React.use(params as Promise<{ id: string }>);
  const tokenId = decodeURIComponent(resolvedParams?.id || "").replace(/^#/, "");
  const { session, status } = useAuth();
  const token = session?.token;

  const { data, error, loading, reload } = useApiData(
    async (signal) => {
      const [tickets, history] = await Promise.all([
        getAllMyTickets(token, signal),
        getTicketHistory(tokenId, signal).then((h) => h.history),
      ]);
      const found = tickets.find((t) => t.tokenId === tokenId);
      if (!found) throw new Error(`Ticket #${tokenId} is not in your wallet`);
      return { ticket: toTicketView(found), history };
    },
    [token, tokenId],
    Boolean(token)
  );

  const wrap = (node: React.ReactNode) => (
    <div className="min-h-screen bg-[#07090E] py-10 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">{node}</div>
  );
  if (!session) {
    return wrap(
      status === "signing-in" ? <LoadingState label="Signing in…" /> : <SignInRequired message="Sign in to view this ticket." />
    );
  }
  if (loading && !data) return wrap(<LoadingState label="Loading ticket…" />);
  if (error || !data) return wrap(<ErrorState message={error ?? "Ticket not found"} onRetry={reload} />);

  return <TicketDetail ticket={data.ticket} history={data.history} token={session.token} onChanged={reload} />;
}

const HISTORY_META: Record<
  ApiHistoryItem["type"],
  { title: string; icon: typeof Sparkles; color: string; dot: string }
> = {
  mint: {
    title: "Token Minted",
    icon: Sparkles,
    color: "bg-emerald-500/20 text-emerald-400 border-emerald-500/30",
    dot: "bg-emerald-400",
  },
  resell: {
    title: "Resale",
    icon: DollarSign,
    color: "bg-cyan-500/20 text-cyan-400 border-cyan-500/30",
    dot: "bg-cyan-400",
  },
  redeem: {
    title: "Gate Check-In",
    icon: ShieldCheck,
    color: "bg-purple-500/20 text-purple-400 border-purple-500/30",
    dot: "bg-purple-400",
  },
  transfer: {
    title: "Wallet Transfer",
    icon: ArrowRightLeft,
    color: "bg-indigo-500/20 text-indigo-400 border-indigo-500/30",
    dot: "bg-indigo-400",
  },
};

function historyTitle(item: ApiHistoryItem): string {
  if (item.type === "resell") {
    // A listing is recorded seller → zero address; a sale is seller → buyer.
    return item.toWallet === ZERO_ADDRESS ? "Listed on Marketplace" : "Resale Purchase";
  }
  return HISTORY_META[item.type]?.title ?? item.type;
}

function TicketDetail({
  ticket,
  history,
  token,
  onChanged,
}: {
  ticket: TicketView;
  history: ApiHistoryItem[];
  token: string;
  onChanged: () => void;
}) {
  const account = useActiveAccount();
  const [isQRModalOpen, setIsQRModalOpen] = useState<boolean>(false);
  const [copiedTx, setCopiedTx] = useState<boolean>(false);
  const [copiedURI, setCopiedURI] = useState<boolean>(false);
  const [copiedWallet, setCopiedWallet] = useState<boolean>(false);
  const [isListingModalOpen, setIsListingModalOpen] = useState<boolean>(false);
  const [resalePriceInput, setResalePriceInput] = useState<string>(
    ticket.maxResalePriceEth !== null ? String(ticket.maxResalePriceEth) : ""
  );
  const [busy, setBusy] = useState<"list" | "cancel" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [now] = useState(() => Date.now());
  const salesOpen = ticket.saleDeadline ? new Date(ticket.saleDeadline).getTime() > now : false;

  const copyToClipboard = (
    text: string,
    setFn: React.Dispatch<React.SetStateAction<boolean>>
  ) => {
    navigator.clipboard.writeText(text);
    setFn(true);
    setTimeout(() => setFn(false), 2000);
  };

  const getStatusBadge = (status: TicketView["status"]) => {
    switch (status) {
      case "ACTIVE":
        return (
          <span className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 backdrop-blur-md flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            ACTIVE PASS
          </span>
        );
      case "RESALE":
        return (
          <span className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-amber-500/20 text-amber-400 border border-amber-500/40 backdrop-blur-md flex items-center gap-1.5">
            <Tag className="w-3.5 h-3.5" />
            LISTED FOR RESALE ({formatEth(ticket.resalePriceEth)} ETH)
          </span>
        );
      case "USED":
        return (
          <span className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-rose-500/20 text-rose-400 border border-rose-500/30 backdrop-blur-md">
            USED / EXPIRED
          </span>
        );
      default:
        return null;
    }
  };

  const handleListResaleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const price = Number(resalePriceInput);
    const invalid = resalePriceError(price, ticket.maxResalePriceEth);
    if (invalid) {
      setActionError(invalid);
      return;
    }
    if (!account) {
      setActionError("Connect the wallet that owns this ticket");
      return;
    }
    setBusy("list");
    setActionError(null);
    try {
      const txHash = await createListingOnChain(account, ticket.tokenId, price);
      await createResaleListing(token, { tokenId: ticket.tokenId, price, txHash });
      setIsListingModalOpen(false);
      onChanged();
    } catch (err) {
      setActionError(errorMessage(err, "Listing failed"));
    } finally {
      setBusy(null);
    }
  };

  const handleCancelListing = async () => {
    if (!account) {
      setActionError("Connect the wallet that owns this ticket");
      return;
    }
    setBusy("cancel");
    setActionError(null);
    try {
      const txHash = await cancelListingOnChain(account, ticket.tokenId);
      await cancelResaleListing(token, ticket.tokenId, txHash);
      onChanged();
    } catch (err) {
      setActionError(errorMessage(err, "Cancelling the listing failed"));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#07090E] py-10 px-4 sm:px-6 lg:px-8 text-white max-w-7xl mx-auto space-y-8">
      {/* Back Button & Breadcrumbs */}
      <div className="flex items-center justify-between">
        <Link
          href="/my-tickets"
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-gray-900/80 border border-gray-800 text-xs font-semibold text-gray-300 hover:text-white hover:border-emerald-500/40 transition-colors"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Back to Ticket Gallery</span>
        </Link>

        <div className="flex items-center gap-2">
          {getStatusBadge(ticket.status)}
        </div>
      </div>

      {/* Main Grid: Showcase Card (Left) & Provenance Timeline / Details (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* LEFT COLUMN: NFT Showcase Card & Actions */}
        <div className="lg:col-span-1 space-y-6">
          {/* Visual Metallic NFT Card Container */}
          <div className="relative rounded-3xl bg-[#0B0F17] border border-emerald-500/30 overflow-hidden shadow-2xl shadow-emerald-950/30 p-5 space-y-5">
            {/* Poster Showcase Container */}
            <div className="relative w-full h-80 rounded-2xl overflow-hidden bg-gray-900 border border-white/10 group">
              <Poster
                src={ticket.posterUrl}
                alt={ticket.eventTitle}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0B0F17] via-transparent to-black/50" />

              {/* Holographic Token ID Badge */}
              <div className="absolute top-4 left-4 px-3.5 py-1.5 rounded-xl bg-black/80 backdrop-blur-md border border-emerald-500/40 text-emerald-400 text-xs font-mono font-bold flex items-center gap-1.5 shadow-xl">
                <Sparkles className="w-4 h-4 text-cyan-400" />
                <span>Token ID #{ticket.tokenId}</span>
              </div>

              {/* Security Shield Overlay Badge */}
              <div className="absolute bottom-4 right-4 px-3 py-1.5 rounded-xl bg-black/80 backdrop-blur-md border border-white/10 text-xs font-medium text-gray-200 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span>Verified ERC-721</span>
              </div>
            </div>

            {/* Title & Metadata */}
            <div className="space-y-3">
              <h2 className="text-xl font-extrabold text-white leading-snug">
                {ticket.eventTitle}
              </h2>

              <div className="space-y-2 text-xs text-gray-300 border-y border-gray-800/80 py-3">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                  <span>{formatDateTime(ticket.eventDate)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-cyan-400 flex-shrink-0" />
                  <span>{ticket.venue}</span>
                </div>
              </div>
            </div>

            {/* Action CTAs */}
            <div className="space-y-3 pt-1">
              {ticket.status === "ACTIVE" && (
                <button
                  onClick={() => setIsQRModalOpen(true)}
                  className="w-full py-3.5 px-4 rounded-2xl font-extrabold text-xs tracking-wider bg-gradient-to-r from-emerald-500 via-cyan-400 to-emerald-500 hover:from-emerald-400 hover:to-cyan-400 text-black flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/25 transition-all active:scale-[0.98]"
                >
                  <QrCode className="w-4 h-4" />
                  <span>View Dynamic Entry QR</span>
                </button>
              )}

              {ticket.status === "ACTIVE" && salesOpen && (
                <button
                  onClick={() => {
                    setActionError(null);
                    setIsListingModalOpen(true);
                  }}
                  className="w-full py-3 px-4 rounded-2xl font-bold text-xs bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center gap-2 transition-colors"
                >
                  <Tag className="w-4 h-4" />
                  <span>List Ticket for Resale</span>
                </button>
              )}

              {ticket.status === "RESALE" && (
                <>
                  <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs text-center font-medium">
                    Listed on the resale marketplace for {formatEth(ticket.resalePriceEth)} ETH
                  </div>
                  <button
                    onClick={handleCancelListing}
                    disabled={busy !== null}
                    className="w-full py-3 px-4 rounded-2xl font-bold text-xs bg-gray-900 hover:bg-gray-800 text-gray-200 border border-gray-700 flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                  >
                    {busy === "cancel" ? <Loader2 className="w-4 h-4 animate-spin" /> : <XCircle className="w-4 h-4" />}
                    <span>{busy === "cancel" ? "Cancelling…" : "Cancel Listing"}</span>
                  </button>
                </>
              )}

              {ticket.status === "USED" && (
                <div className="p-3 rounded-2xl bg-gray-800/60 border border-gray-700 text-gray-300 text-xs text-center font-medium">
                  Checked in{ticket.usedAt ? ` on ${formatDateTime(ticket.usedAt)}` : ""}
                </div>
              )}

              {actionError && !isListingModalOpen && (
                <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs">
                  {actionError}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: On-Chain Details & Provenance History Timeline */}
        <div className="lg:col-span-2 space-y-8">
          {/* On-Chain Provenance Overview Card */}
          <div className="p-6 sm:p-8 rounded-3xl bg-[#0B0F17] border border-gray-800/80 space-y-6">
            <div className="flex items-center justify-between border-b border-gray-800 pb-4">
              <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm tracking-wider uppercase">
                <Layers className="w-4 h-4" />
                <h2>NFT Token Specifications</h2>
              </div>
              <span className="text-xs font-mono text-gray-400">
                Optimism Sepolia L2
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Owner Wallet */}
              <div className="p-4 rounded-2xl bg-gray-900/60 border border-gray-800 space-y-1">
                <span className="text-xs text-gray-400 block font-medium">
                  Current Owner Wallet
                </span>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono text-gray-200 truncate">
                    {ticket.ownerWallet}
                  </span>
                  <button
                    onClick={() =>
                      copyToClipboard(ticket.ownerWallet, setCopiedWallet)
                    }
                    className="p-1 text-gray-400 hover:text-emerald-400 transition-colors"
                  >
                    {copiedWallet ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              {/* Mint Date */}
              <div className="p-4 rounded-2xl bg-gray-900/60 border border-gray-800 space-y-1">
                <span className="text-xs text-gray-400 block font-medium">
                  Mint Timestamp
                </span>
                <span className="text-xs font-mono text-gray-200 block">
                  {formatDateTime(ticket.mintedAt)}
                </span>
              </div>

              {/* Mint Tx Hash */}
              <div className="p-4 rounded-2xl bg-gray-900/60 border border-gray-800 space-y-1 sm:col-span-2">
                <span className="text-xs text-gray-400 block font-medium">
                  Mint Transaction Hash
                </span>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono text-emerald-400 truncate">
                    {ticket.mintTxHash}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() =>
                        copyToClipboard(ticket.mintTxHash, setCopiedTx)
                      }
                      className="p-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 transition-colors"
                      title="Copy Transaction Hash"
                    >
                      {copiedTx ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <a
                      href={explorerTxUrl(ticket.mintTxHash)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 transition-colors"
                      title="View on Explorer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              </div>

              {/* IPFS Token URI Link */}
              <div className="p-4 rounded-2xl bg-gray-900/60 border border-gray-800 space-y-1 sm:col-span-2">
                <span className="text-xs text-gray-400 block font-medium">
                  IPFS Token URI Metadata
                </span>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono text-cyan-400 truncate">
                    {ticket.tokenURI}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() =>
                        copyToClipboard(ticket.tokenURI, setCopiedURI)
                      }
                      className="p-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 transition-colors"
                    >
                      {copiedURI ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <a
                      href={ipfsToHttp(ticket.tokenURI)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* On-Chain Provenance History Timeline */}
          <div className="p-6 sm:p-8 rounded-3xl bg-[#0B0F17] border border-gray-800/80 space-y-6">
            <div className="flex items-center justify-between border-b border-gray-800 pb-4">
              <div className="flex items-center gap-2 text-cyan-400 font-bold text-sm tracking-wider uppercase">
                <Clock className="w-4 h-4" />
                <h2>On-Chain Provenance Timeline</h2>
              </div>
              <span className="text-xs text-gray-400">
                {history.length} Lifecycle Events
              </span>
            </div>

            {/* Timeline List */}
            <div className="relative pl-6 space-y-8 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-gradient-to-b before:from-emerald-500 before:via-cyan-500 before:to-gray-800">
              {history.length === 0 && (
                <p className="text-xs text-gray-400">No confirmed transactions recorded yet.</p>
              )}
              {history.map((item, index) => {
                const meta = HISTORY_META[item.type] ?? HISTORY_META.transfer;
                const IconComponent = meta.icon;

                return (
                  <div key={index} className="relative group">
                    {/* Timeline Dot Marker */}
                    <div className={`absolute -left-[31px] top-1 w-4 h-4 rounded-full border-2 border-[#0B0F17] ${meta.dot} shadow-md`} />

                    {/* Timeline Entry Card */}
                    <div className="p-4 rounded-2xl bg-gray-900/60 border border-gray-800/80 space-y-2 hover:border-gray-700 transition-colors">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-xs font-bold border flex items-center gap-1 ${meta.color}`}
                          >
                            <IconComponent className="w-3 h-3" />
                            {historyTitle(item)}
                          </span>
                          {item.price > 0 && (
                            <span className="text-xs font-bold text-emerald-400">
                              {formatEth(item.price)} ETH
                            </span>
                          )}
                        </div>
                        <span className="text-xs text-gray-400 font-mono">
                          {formatDateTime(item.timestamp)}
                        </span>
                      </div>

                      {/* From / To Info */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-gray-300 pt-1">
                        <div>
                          <span className="text-gray-400 block text-[11px]">From</span>
                          <span className="font-mono text-gray-200 truncate block">
                            {item.fromWallet === ZERO_ADDRESS ? "—" : item.fromWallet}
                          </span>
                        </div>
                        <div>
                          <span className="text-gray-400 block text-[11px]">To</span>
                          <span className="font-mono text-gray-200 truncate block">
                            {item.toWallet === ZERO_ADDRESS
                              ? item.type === "resell"
                                ? "Resale marketplace"
                                : "—"
                              : item.toWallet}
                          </span>
                        </div>
                      </div>

                      {/* Transaction Hash */}
                      {isRealTxHash(item.txHash) && (
                        <div className="pt-2 border-t border-gray-800/60 flex items-center justify-between text-[11px] text-gray-400">
                          <span className="font-mono truncate">Tx: {item.txHash}</span>
                          <a
                            href={explorerTxUrl(item.txHash)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-cyan-400 hover:text-cyan-300 flex items-center gap-1 ml-2 flex-shrink-0"
                          >
                            <span>Explorer</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Dynamic Entry QR Code Modal */}
      <DynamicQRModal
        isOpen={isQRModalOpen}
        onClose={() => setIsQRModalOpen(false)}
        ticket={ticket}
      />

      {/* Resale Listing Modal */}
      {isListingModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/80 backdrop-blur-md"
            onClick={() => busy !== "list" && setIsListingModalOpen(false)}
          />
          <div className="relative z-10 w-full max-w-md bg-[#0B0F17] border border-amber-500/30 rounded-3xl p-6 shadow-2xl space-y-4 text-white">
            <div className="flex items-center gap-2">
              <Tag className="w-5 h-5 text-amber-400" />
              <h3 className="text-lg font-bold">List Ticket for Resale</h3>
            </div>
            <p className="text-xs text-gray-400">
              Set your resale price. The smart contract rejects any price above the organizer&apos;s resale cap.
            </p>

            <form onSubmit={handleListResaleSubmit} className="space-y-4 pt-2">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-300 block">
                  Resale Price (ETH)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={resalePriceInput}
                    onChange={(e) => setResalePriceInput(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl bg-gray-900 border border-gray-800 text-sm text-white focus:outline-none focus:border-amber-500/60"
                    required
                  />
                  <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-mono text-amber-400 font-bold">
                    ETH
                  </span>
                </div>
                {ticket.maxResalePriceEth !== null && (
                  <span className="text-[11px] text-gray-400 block">
                    Max Allowed Cap: {formatEth(ticket.maxResalePriceEth)} ETH
                  </span>
                )}
              </div>

              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
                <span>
                  The ticket stays in your wallet while listed. You cannot use it for entry until you cancel the
                  listing. Your wallet signs one transaction to list it.
                </span>
              </div>

              {actionError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs">
                  {actionError}
                </div>
              )}

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  disabled={busy === "list"}
                  onClick={() => setIsListingModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl text-xs font-semibold bg-gray-800 text-gray-300 hover:bg-gray-700 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy === "list"}
                  className="flex-1 py-2.5 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-black shadow-lg shadow-amber-500/20 transition-all disabled:opacity-60 flex items-center justify-center gap-2"
                >
                  {busy === "list" && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {busy === "list" ? "Listing…" : "Confirm Listing"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
