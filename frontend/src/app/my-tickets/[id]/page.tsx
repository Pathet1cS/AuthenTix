"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  QrCode,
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
  DollarSign,
  AlertCircle,
  Loader2,
  XCircle,
  Ticket,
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
    <div className="min-h-screen py-10 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">{node}</div>
  );
  if (!session) {
    return wrap(
      status === "signing-in" ? (
        <LoadingState label="Signing in..." />
      ) : (
        <SignInRequired message="Sign in to view this ticket." />
      )
    );
  }
  if (loading && !data) return wrap(<LoadingState label="Loading ticket..." />);
  if (error || !data) return wrap(<ErrorState message={error ?? "Ticket not found"} onRetry={reload} />);

  return <TicketDetail ticket={data.ticket} history={data.history} token={session.token} onChanged={reload} />;
}

const HISTORY_META: Record<
  ApiHistoryItem["type"],
  { title: string; icon: typeof Ticket; color: string; dot: string }
> = {
  mint: {
    title: "Token Minted",
    icon: Ticket,
    color: "bg-[#d8f658]/15 text-[#d8f658] border-[#d8f658]/40",
    dot: "bg-[#d8f658]",
  },
  resell: {
    title: "Resale",
    icon: DollarSign,
    color: "bg-[#fbbf24]/15 text-[#fbbf24] border-[#fbbf24]/40",
    dot: "bg-[#fbbf24]",
  },
  redeem: {
    title: "Gate Check-In",
    icon: ShieldCheck,
    color: "bg-[#4ade80]/15 text-[#4ade80] border-[#4ade80]/40",
    dot: "bg-[#4ade80]",
  },
  transfer: {
    title: "Wallet Transfer",
    icon: ArrowRightLeft,
    color: "bg-[#43cae8]/15 text-[#43cae8] border-[#43cae8]/40",
    dot: "bg-[#43cae8]",
  },
};

function historyTitle(item: ApiHistoryItem): string {
  if (item.type === "resell") {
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

  useEffect(() => {
    if (!isListingModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && busy !== "list") setIsListingModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isListingModalOpen, busy]);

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
          <span className="px-3 py-1 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#4ade80]/15 text-[#4ade80] border border-[#4ade80]/45 inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[#4ade80]" aria-hidden="true" />
            Active Pass
          </span>
        );
      case "RESALE":
        return (
          <span className="px-3 py-1 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#fbbf24]/15 text-[#fbbf24] border border-[#fbbf24]/45 inline-flex items-center gap-1.5">
            <Tag className="w-3.5 h-3.5" aria-hidden="true" />
            Listed ({formatEth(ticket.resalePriceEth)} ETH)
          </span>
        );
      case "USED":
        return (
          <span className="px-3 py-1 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#f87171]/15 text-[#f87171] border border-[#f87171]/45">
            Used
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
    <div className="min-h-screen py-10 px-4 sm:px-6 lg:px-8 text-[#f7f6fa] max-w-7xl mx-auto space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/my-tickets"
          className="inline-flex items-center gap-2 min-h-[40px] px-3.5 rounded-[2px] bg-[#100e1b] border border-white/20 font-mono text-xs uppercase tracking-[0.06em] text-[#d4d2e3] hover:text-[#d8f658] hover:border-[#d8f658] transition-colors"
        >
          <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          <span>Back to My Tickets</span>
        </Link>

        <div>{getStatusBadge(ticket.status)}</div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* LEFT COLUMN */}
        <div className="lg:col-span-1 space-y-6">
          <div className="board-panel-strong p-5 space-y-5">
            <div className="relative w-full aspect-[4/3] rounded-[2px] overflow-hidden bg-[#0b0915] border border-white/14">
              <Poster
                src={ticket.posterUrl}
                alt={ticket.eventTitle}
                className="w-full h-full object-cover"
              />
              <div className="absolute top-3 left-3 px-2.5 py-1 rounded-[2px] bg-[#07060c]/90 border border-[#d8f658]/50 text-[#d8f658] font-mono text-xs font-semibold">
                TOKEN #{ticket.tokenId}
              </div>
              <div className="absolute bottom-3 right-3 px-2.5 py-1 rounded-[2px] bg-[#07060c]/90 border border-white/20 font-mono text-[11px] text-[#f7f6fa] inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#4ade80]" aria-hidden="true" />
                <span>ERC-721</span>
              </div>
            </div>

            <div className="space-y-3">
              <h1 className="font-display text-xl font-extrabold uppercase text-[#f7f6fa] leading-snug">
                {ticket.eventTitle}
              </h1>

              <div className="space-y-2 font-mono text-xs text-[#d4d2e3] border-y border-white/14 py-3">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-[#43cae8] shrink-0" aria-hidden="true" />
                  <span>{formatDateTime(ticket.eventDate)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[#9d9bb5] shrink-0" aria-hidden="true" />
                  <span>{ticket.venue}</span>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              {ticket.status === "ACTIVE" && (
                <button
                  type="button"
                  onClick={() => setIsQRModalOpen(true)}
                  className="w-full min-h-[46px] px-4 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#d8f658] hover:bg-[#c5e83a] text-[#07060c] flex items-center justify-center gap-2 transition-colors"
                >
                  <QrCode className="w-4 h-4" aria-hidden="true" />
                  <span>Open 30s Entry QR</span>
                </button>
              )}

              {ticket.status === "ACTIVE" && salesOpen && (
                <button
                  type="button"
                  onClick={() => {
                    setActionError(null);
                    setIsListingModalOpen(true);
                  }}
                  className="w-full min-h-[44px] px-4 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#07060c] hover:border-[#fbbf24] text-[#fbbf24] border border-[#fbbf24]/45 flex items-center justify-center gap-2 transition-colors"
                >
                  <Tag className="w-4 h-4" aria-hidden="true" />
                  <span>List for Resale</span>
                </button>
              )}

              {ticket.status === "RESALE" && (
                <>
                  <div className="p-3 rounded-[2px] bg-[#fbbf24]/10 border border-[#fbbf24]/40 text-[#fbbf24] font-mono text-xs text-center">
                    Listed for {formatEth(ticket.resalePriceEth)} ETH
                  </div>
                  <button
                    type="button"
                    onClick={handleCancelListing}
                    disabled={busy !== null}
                    className="w-full min-h-[44px] px-4 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#07060c] hover:border-white/40 text-[#f7f6fa] border border-white/25 flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                  >
                    {busy === "cancel" ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <XCircle className="w-4 h-4" aria-hidden="true" />}
                    <span>{busy === "cancel" ? "Cancelling..." : "Cancel Listing"}</span>
                  </button>
                </>
              )}

              {ticket.status === "USED" && (
                <div className="p-3 rounded-[2px] bg-[#07060c] border border-white/14 text-[#d4d2e3] font-mono text-xs text-center">
                  Checked in{ticket.usedAt ? ` on ${formatDateTime(ticket.usedAt)}` : ""}
                </div>
              )}

              {actionError && !isListingModalOpen && (
                <div role="alert" className="p-3 rounded-[2px] bg-[#f87171]/10 border border-[#f87171]/45 text-[#f87171] text-xs">
                  {actionError}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN */}
        <div className="lg:col-span-2 space-y-6">
          <div className="board-panel p-6 sm:p-8 space-y-5">
            <div className="flex items-center justify-between border-b border-white/14 pb-4">
              <div className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#d8f658]">
                <Layers className="w-4 h-4" aria-hidden="true" />
                <h2>Token Specifications</h2>
              </div>
              <span className="font-mono text-xs text-[#9d9bb5]">ERC-721</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-[2px] bg-[#07060c] border border-white/14 space-y-1.5">
                <span className="font-mono text-[11px] uppercase text-[#9d9bb5] block">Owner Wallet</span>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono text-[#f7f6fa] truncate">{ticket.ownerWallet}</span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(ticket.ownerWallet, setCopiedWallet)}
                    className="p-1 text-[#9d9bb5] hover:text-[#d8f658]"
                    aria-label="Copy owner wallet"
                  >
                    {copiedWallet ? <Check className="w-3.5 h-3.5 text-[#4ade80]" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                  </button>
                </div>
              </div>

              <div className="p-4 rounded-[2px] bg-[#07060c] border border-white/14 space-y-1.5">
                <span className="font-mono text-[11px] uppercase text-[#9d9bb5] block">Mint Timestamp</span>
                <span className="text-xs font-mono text-[#f7f6fa] block">{formatDateTime(ticket.mintedAt)}</span>
              </div>

              <div className="p-4 rounded-[2px] bg-[#07060c] border border-white/14 space-y-1.5 sm:col-span-2">
                <span className="font-mono text-[11px] uppercase text-[#9d9bb5] block">Mint Transaction Hash</span>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono text-[#d8f658] truncate">{ticket.mintTxHash}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => copyToClipboard(ticket.mintTxHash, setCopiedTx)}
                      className="p-1.5 rounded-[2px] bg-[#100e1b] border border-white/14 hover:border-[#d8f658] text-[#d4d2e3]"
                      aria-label="Copy transaction hash"
                    >
                      {copiedTx ? <Check className="w-3.5 h-3.5 text-[#4ade80]" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                    </button>
                    <a
                      href={explorerTxUrl(ticket.mintTxHash)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 rounded-[2px] bg-[#100e1b] border border-white/14 hover:border-[#d8f658] text-[#d4d2e3]"
                      aria-label="View transaction on explorer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-[2px] bg-[#07060c] border border-white/14 space-y-1.5 sm:col-span-2">
                <span className="font-mono text-[11px] uppercase text-[#9d9bb5] block">IPFS Token URI</span>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono text-[#43cae8] truncate">{ticket.tokenURI}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => copyToClipboard(ticket.tokenURI, setCopiedURI)}
                      className="p-1.5 rounded-[2px] bg-[#100e1b] border border-white/14 hover:border-[#d8f658] text-[#d4d2e3]"
                      aria-label="Copy token URI"
                    >
                      {copiedURI ? <Check className="w-3.5 h-3.5 text-[#4ade80]" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                    </button>
                    <a
                      href={ipfsToHttp(ticket.tokenURI)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 rounded-[2px] bg-[#100e1b] border border-white/14 hover:border-[#d8f658] text-[#d4d2e3]"
                      aria-label="Open token metadata"
                    >
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Provenance History */}
          <div className="board-panel p-6 sm:p-8 space-y-5">
            <div className="flex items-center justify-between border-b border-white/14 pb-4">
              <div className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#43cae8]">
                <Clock className="w-4 h-4" aria-hidden="true" />
                <h2>On-Chain Provenance Timeline</h2>
              </div>
              <span className="font-mono text-xs text-[#9d9bb5]">{history.length} events</span>
            </div>

            <div className="relative pl-6 space-y-5 before:absolute before:left-2 before:top-2 before:bottom-2 before:w-px before:bg-white/20">
              {history.length === 0 && (
                <p className="font-mono text-xs text-[#9d9bb5]">No confirmed transactions recorded yet.</p>
              )}
              {history.map((item, index) => {
                const meta = HISTORY_META[item.type] ?? HISTORY_META.transfer;
                const IconComponent = meta.icon;

                return (
                  <div key={index} className="relative">
                    <div className={`absolute -left-[21px] top-4 w-2.5 h-2.5 rounded-full ${meta.dot}`} aria-hidden="true" />
                    <div className="p-4 rounded-[2px] bg-[#07060c] border border-white/14 space-y-2.5">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`px-2 py-0.5 rounded-[2px] font-mono text-[11px] font-semibold uppercase border inline-flex items-center gap-1 ${meta.color}`}
                          >
                            <IconComponent className="w-3 h-3" aria-hidden="true" />
                            {historyTitle(item)}
                          </span>
                          {item.price > 0 && (
                            <span className="font-mono text-xs font-semibold text-[#d8f658] tabular-nums">
                              {formatEth(item.price)} ETH
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-[11px] text-[#9d9bb5]">
                          {formatDateTime(item.timestamp)}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-[#d4d2e3]">
                        <div>
                          <span className="font-mono text-[10px] uppercase text-[#9d9bb5] block">From</span>
                          <span className="font-mono text-[#f7f6fa] truncate block">
                            {item.fromWallet === ZERO_ADDRESS ? "Mint Contract" : item.fromWallet}
                          </span>
                        </div>
                        <div>
                          <span className="font-mono text-[10px] uppercase text-[#9d9bb5] block">To</span>
                          <span className="font-mono text-[#f7f6fa] truncate block">
                            {item.toWallet === ZERO_ADDRESS
                              ? item.type === "resell"
                                ? "Resale Marketplace"
                                : "None"
                              : item.toWallet}
                          </span>
                        </div>
                      </div>

                      {isRealTxHash(item.txHash) && (
                        <div className="pt-2 border-t border-white/14 flex items-center justify-between font-mono text-[11px] text-[#9d9bb5]">
                          <span className="truncate">Tx: {item.txHash}</span>
                          <a
                            href={explorerTxUrl(item.txHash)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#43cae8] hover:underline inline-flex items-center gap-1 ml-2 shrink-0"
                          >
                            <span>Explorer</span>
                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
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

      <DynamicQRModal
        isOpen={isQRModalOpen}
        onClose={() => setIsQRModalOpen(false)}
        ticket={ticket}
      />

      {isListingModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#07060c]/80 backdrop-blur-sm"
            onClick={() => busy !== "list" && setIsListingModalOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="list-resale-title"
            className="relative z-10 w-full max-w-md bg-[#100e1b] border border-white/28 rounded-[4px] p-6 shadow-2xl space-y-4 text-[#f7f6fa]"
          >
            <div className="flex items-center gap-2">
              <Tag className="w-5 h-5 text-[#fbbf24]" aria-hidden="true" />
              <h3 id="list-resale-title" className="font-display text-lg font-extrabold uppercase">
                List Ticket for Resale
              </h3>
            </div>
            <p className="text-xs text-[#d4d2e3]">
              Set your resale price. The smart contract rejects any price above the organizer&apos;s resale cap.
            </p>

            <form onSubmit={handleListResaleSubmit} className="space-y-4 pt-1">
              <div className="space-y-1.5">
                <label htmlFor="resale-price-input" className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#9d9bb5] block">
                  Resale Price (ETH)
                </label>
                <div className="relative">
                  <input
                    id="resale-price-input"
                    type="number"
                    step="any"
                    min="0"
                    value={resalePriceInput}
                    onChange={(e) => setResalePriceInput(e.target.value)}
                    className="w-full h-11 px-3.5 pr-14 rounded-[2px] bg-[#07060c] border border-white/20 font-mono text-sm text-[#f7f6fa] focus:outline-none focus:border-[#d8f658]"
                    required
                  />
                  <span className="absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-xs text-[#fbbf24] font-semibold">
                    ETH
                  </span>
                </div>
                {ticket.maxResalePriceEth !== null && (
                  <span className="font-mono text-[11px] text-[#9d9bb5] block">
                    Max Allowed Cap: {formatEth(ticket.maxResalePriceEth)} ETH
                  </span>
                )}
              </div>

              <div className="p-3 rounded-[2px] bg-[#07060c] border border-[#fbbf24]/40 text-[#fbbf24] text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  The ticket stays in your wallet while listed. You cannot use it for entry until you cancel the listing.
                </span>
              </div>

              {actionError && (
                <div role="alert" className="p-3 rounded-[2px] bg-[#f87171]/10 border border-[#f87171]/45 text-[#f87171] text-xs">
                  {actionError}
                </div>
              )}

              <div className="flex gap-3 pt-1">
                <button
                  type="button"
                  disabled={busy === "list"}
                  onClick={() => setIsListingModalOpen(false)}
                  className="flex-1 min-h-[44px] rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#07060c] text-[#d4d2e3] border border-white/25 hover:text-[#f7f6fa]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy === "list"}
                  className="flex-1 min-h-[44px] rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#d8f658] hover:bg-[#c5e83a] text-[#07060c] disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {busy === "list" && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                  {busy === "list" ? "Listing..." : "Confirm Listing"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
