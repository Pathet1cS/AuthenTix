"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ChevronRight,
  MapPin,
  Clock,
  Calendar,
  ShieldCheck,
  Share2,
  CalendarPlus,
  Copy,
  Check,
  Layers,
  CheckCircle2,
  Ticket,
  UserCheck,
} from "lucide-react";
import { PurchaseTicketModal } from "@/components/events/PurchaseTicketModal";
import { getEvent } from "@/lib/api/endpoints";
import { toEventView, type EventView } from "@/lib/views";
import { useApiData } from "@/lib/useApiData";
import { CONTRACT_ADDRESS } from "@/lib/chain";
import { formatDate, formatDateTime, formatEth, formatTime, shortAddress } from "@/lib/format";
import { ErrorState, LoadingState, Poster } from "@/components/ui/PageState";

interface PageProps {
  params: Promise<{ id: string }> | { id: string };
}

export default function EventDetailPage({ params }: PageProps) {
  const resolvedParams = React.use(params as Promise<{ id: string }>);
  const eventId = resolvedParams?.id;

  const { data, error, loading, reload } = useApiData(
    (signal) => getEvent(eventId, signal),
    [eventId]
  );

  if (loading && !data) {
    return (
      <div className="min-h-screen pt-10 px-4 max-w-7xl mx-auto">
        <LoadingState label="Loading event details..." />
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="min-h-screen pt-10 px-4 max-w-7xl mx-auto space-y-4">
        <ErrorState message={error ?? "Event not found"} onRetry={reload} />
        <Link href="/" className="block text-center font-mono text-xs uppercase text-[#d8f658] hover:underline">
          Back to events
        </Link>
      </div>
    );
  }

  return <EventDetail event={toEventView(data)} onPurchased={reload} />;
}

function googleCalendarUrl(event: EventView): string {
  const start = new Date(event.eventDate);
  const end = new Date(start.getTime() + 3 * 60 * 60 * 1000);
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title,
    dates: `${fmt(start)}/${fmt(end)}`,
    details: event.description,
    location: event.venue,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function EventDetail({ event, onPurchased }: { event: EventView; onPurchased: () => void }) {
  const [isPurchaseModalOpen, setIsPurchaseModalOpen] = useState(false);
  const [copiedWallet, setCopiedWallet] = useState(false);
  const [copiedIpfs, setCopiedIpfs] = useState(false);
  const [copiedContract, setCopiedContract] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);

  const { soldPercent } = event;
  const canBuy = event.phase === "ON_SALE";

  const copyToClipboard = (
    text: string,
    setFn: React.Dispatch<React.SetStateAction<boolean>>
  ) => {
    navigator.clipboard.writeText(text);
    setFn(true);
    setTimeout(() => setFn(false), 2000);
  };

  const contractAddress = CONTRACT_ADDRESS || "Not configured";
  const ipfsUri = event.metadataCid ? `ipfs://${event.metadataCid.replace(/^ipfs:\/\//, "")}` : "Pending upload";

  return (
    <div className="min-h-screen pb-20 pt-6 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto space-y-8">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.05em] text-[#9d9bb5] overflow-x-auto whitespace-nowrap py-1">
        <Link href="/" className="hover:text-[#d8f658] transition-colors">
          Events
        </Link>
        <ChevronRight className="w-3.5 h-3.5 text-white/30 shrink-0" aria-hidden="true" />
        <span className="text-[#f7f6fa] font-semibold truncate max-w-[260px] sm:max-w-md">
          {event.title}
        </span>
      </nav>

      {/* Event Poster Header */}
      <div className="board-panel-strong overflow-hidden">
        <div className="relative w-full aspect-[21/9] min-h-[260px] max-h-[420px] bg-[#0b0915] overflow-hidden">
          <Poster
            src={event.posterUrl}
            alt={event.title}
            className="w-full h-full object-cover object-center"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#100e1b] via-[#100e1b]/65 to-transparent" />

          <div className="absolute top-4 left-4 right-4 flex items-center justify-between gap-2">
            <span className="px-2.5 py-1 rounded-[2px] font-mono text-[11px] font-semibold uppercase tracking-[0.06em] bg-[#07060c]/90 text-[#d8f658] border border-[#d8f658]/50">
              On-chain event #{event.onChainEventId ?? "pending"}
            </span>
            <div>
              {event.phase === "SOLD_OUT" && (
                <span className="px-2.5 py-1 rounded-[2px] font-mono text-[11px] font-semibold uppercase bg-[#07060c]/90 text-[#f87171] border border-[#f87171]/50">
                  Sold Out
                </span>
              )}
              {event.phase === "ON_SALE" && (
                <span className="px-2.5 py-1 rounded-[2px] font-mono text-[11px] font-semibold uppercase bg-[#d8f658] text-[#07060c]">
                  On Sale
                </span>
              )}
              {event.phase === "SALES_CLOSED" && (
                <span className="px-2.5 py-1 rounded-[2px] font-mono text-[11px] font-semibold uppercase bg-[#07060c]/90 text-[#fbbf24] border border-[#fbbf24]/50">
                  Sales Closed
                </span>
              )}
              {(event.phase === "ENDED" || event.phase === "NOT_LIVE") && (
                <span className="px-2.5 py-1 rounded-[2px] font-mono text-[11px] font-semibold uppercase bg-[#07060c]/90 text-[#9d9bb5] border border-white/20">
                  {event.phase === "ENDED" ? "Ended" : "Not Live"}
                </span>
              )}
            </div>
          </div>

          <div className="absolute bottom-0 left-0 right-0 p-6 sm:p-8 space-y-4">
            <h1 className="font-display text-2xl sm:text-4xl md:text-5xl font-extrabold uppercase text-[#f7f6fa] tracking-tight leading-tight max-w-4xl">
              {event.title}
            </h1>

            <div className="flex flex-wrap items-center gap-4 sm:gap-6 font-mono text-xs text-[#d4d2e3] pt-3 border-t border-white/14">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#d8f658]" aria-hidden="true" />
                <span>{formatDate(event.eventDate)}</span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#43cae8]" aria-hidden="true" />
                <span>{formatTime(event.eventDate)}</span>
              </div>
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[#9d9bb5]" aria-hidden="true" />
                <span className="truncate max-w-xs">{event.venue}</span>
              </div>
              {event.payeeWallet && (
                <button
                  type="button"
                  onClick={() => copyToClipboard(event.payeeWallet!, setCopiedWallet)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] bg-[#07060c]/90 border border-white/20 hover:border-[#d8f658] text-xs font-mono text-[#d4d2e3] hover:text-[#d8f658] transition-colors"
                  title="Organizer wallet (receives ticket payments)"
                >
                  <UserCheck className="w-3.5 h-3.5 text-[#d8f658]" aria-hidden="true" />
                  <span>Organizer {shortAddress(event.payeeWallet)}</span>
                  {copiedWallet ? (
                    <Check className="w-3 h-3 text-[#4ade80]" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3 h-3 text-[#9d9bb5]" aria-hidden="true" />
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-6">
          <section className="board-panel p-6 sm:p-8 space-y-4">
            <h2 className="font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#d8f658]">
              About This Event
            </h2>
            <p className="text-[#f7f6fa] text-sm sm:text-base leading-relaxed">
              {event.description}
            </p>
            <p className="text-[#9d9bb5] text-xs sm:text-sm leading-relaxed">
              Tickets for this event are issued as ERC-721 smart contract tokens. Ownership verifies entry at the gate via 30-second rotating wallet-signed QR codes.
            </p>
          </section>

          {/* On-Chain Provenance */}
          <section className="board-panel p-6 sm:p-8 space-y-4">
            <div className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#43cae8]">
              <Layers className="w-4 h-4" aria-hidden="true" />
              <h2>On-Chain Provenance &amp; Metadata</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-[2px] bg-[#07060c] border border-white/14 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] uppercase text-[#9d9bb5]">IPFS Metadata</span>
                  <span className="font-mono text-[10px] uppercase text-[#4ade80]">Pinned</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono text-[#f7f6fa] truncate">{ipfsUri}</span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(ipfsUri, setCopiedIpfs)}
                    className="p-1.5 rounded-[2px] bg-[#100e1b] border border-white/14 hover:border-[#d8f658] text-[#d4d2e3] shrink-0"
                    aria-label="Copy IPFS URI"
                  >
                    {copiedIpfs ? <Check className="w-3.5 h-3.5 text-[#4ade80]" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                  </button>
                </div>
              </div>

              <div className="p-4 rounded-[2px] bg-[#07060c] border border-white/14 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] uppercase text-[#9d9bb5]">ERC-721 Contract</span>
                  <span className="font-mono text-[10px] uppercase text-[#43cae8]">Active</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono text-[#f7f6fa] truncate">{contractAddress}</span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(contractAddress, setCopiedContract)}
                    className="p-1.5 rounded-[2px] bg-[#100e1b] border border-white/14 hover:border-[#d8f658] text-[#d4d2e3] shrink-0"
                    aria-label="Copy contract address"
                  >
                    {copiedContract ? <Check className="w-3.5 h-3.5 text-[#4ade80]" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Resale Policy Board */}
          <section className="board-panel p-6 sm:p-8 space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-[2px] bg-[#d8f658] text-[#07060c] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="font-display text-lg font-extrabold uppercase text-[#f7f6fa]">
                  Resale Policy &amp; Anti-Scalping Rules
                </h2>
                <p className="text-xs text-[#9d9bb5]">
                  Enforced at the smart contract level for every secondary transfer.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-[2px] bg-[#07060c] border border-white/14">
                <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#9d9bb5] block">
                  Max Resale Price Cap
                </span>
                <span className="font-mono text-base font-semibold text-[#d8f658] tabular-nums block mt-1">
                  {formatEth(event.maxResalePriceEth)} ETH
                </span>
                <span className="text-[11px] text-[#9d9bb5] block mt-1">Enforced on-chain</span>
              </div>

              <div className="p-4 rounded-[2px] bg-[#07060c] border border-white/14">
                <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#9d9bb5] block">
                  Secondary Market
                </span>
                <span className="font-mono text-base font-semibold text-[#43cae8] block mt-1">
                  AuthenTix Native
                </span>
                <span className="text-[11px] text-[#9d9bb5] block mt-1">Platform contract only</span>
              </div>

              <div className="p-4 rounded-[2px] bg-[#07060c] border border-white/14">
                <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#9d9bb5] block">
                  Sale Deadline
                </span>
                <span className="font-mono text-sm font-semibold text-[#f7f6fa] block mt-1">
                  {formatDateTime(event.saleDeadline)}
                </span>
                <span className="text-[11px] text-[#9d9bb5] block mt-1">Primary &amp; resale close</span>
              </div>
            </div>
          </section>
        </div>

        {/* Sticky Sidebar Purchase Board */}
        <div className="lg:col-span-1">
          <div className="sticky top-24 board-panel-strong p-6 space-y-6">
            <div>
              <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#9d9bb5] block">
                Ticket Face Value
              </span>
              <div className="font-mono text-3xl font-semibold text-[#d8f658] tabular-nums mt-1">
                {event.ticketPriceEth > 0 ? `${formatEth(event.ticketPriceEth)} ETH` : "Free"}
              </div>
            </div>

            <div className="space-y-2 pt-4 border-t border-white/14">
              <div className="flex items-center justify-between font-mono text-xs tabular-nums">
                <span className="text-[#9d9bb5] uppercase">Remaining Quota</span>
                <span className="text-[#f7f6fa] font-semibold">
                  {event.remainingQuota} / {event.totalCapacity}
                </span>
              </div>
              <div className="w-full h-2 bg-[#07060c] border border-white/14 overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    soldPercent >= 100
                      ? "bg-[#f87171]"
                      : soldPercent >= 80
                      ? "bg-[#fbbf24]"
                      : "bg-[#d8f658]"
                  }`}
                  style={{ width: `${Math.min(100, soldPercent)}%` }}
                />
              </div>
              <div className="flex justify-between font-mono text-[11px] text-[#9d9bb5] tabular-nums">
                <span>{soldPercent}% sold</span>
                <span className="text-[#43cae8]">Max 4 per wallet</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsPurchaseModalOpen(true)}
              disabled={!canBuy}
              className={`w-full min-h-[48px] px-6 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] transition-colors flex items-center justify-center gap-2 ${
                !canBuy
                  ? "bg-[#171426] text-[#9d9bb5] border border-white/14"
                  : "bg-[#d8f658] hover:bg-[#c5e83a] text-[#07060c]"
              }`}
            >
              <Ticket className="w-4 h-4" aria-hidden="true" />
              <span>
                {canBuy
                  ? "Mint Ticket"
                  : event.phase === "SOLD_OUT"
                  ? "Sold Out"
                  : event.phase === "SALES_CLOSED"
                  ? "Sales Closed"
                  : "Not Available"}
              </span>
            </button>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => copyToClipboard(window.location.href, setCopiedShare)}
                className="min-h-[44px] px-3 rounded-[2px] bg-[#07060c] hover:border-[#d8f658] border border-white/20 font-mono text-[11px] uppercase tracking-[0.05em] text-[#d4d2e3] hover:text-[#d8f658] flex items-center justify-center gap-1.5 transition-colors"
              >
                {copiedShare ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#4ade80]" aria-hidden="true" />
                    <span className="text-[#4ade80]">Copied</span>
                  </>
                ) : (
                  <>
                    <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Share</span>
                  </>
                )}
              </button>

              <a
                href={googleCalendarUrl(event)}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-3 rounded-[2px] bg-[#07060c] hover:border-[#d8f658] border border-white/20 font-mono text-[11px] uppercase tracking-[0.05em] text-[#d4d2e3] hover:text-[#d8f658] flex items-center justify-center gap-1.5 transition-colors"
              >
                <CalendarPlus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Calendar</span>
              </a>
            </div>

            <div className="space-y-2 pt-4 border-t border-white/14 text-xs text-[#d4d2e3]">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#4ade80] mt-0.5 shrink-0" aria-hidden="true" />
                <span>Direct payment to organizer, then ERC-721 pass minted to your wallet</span>
              </div>
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#4ade80] mt-0.5 shrink-0" aria-hidden="true" />
                <span>Minting gas covered by the platform relayer</span>
              </div>
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#4ade80] mt-0.5 shrink-0" aria-hidden="true" />
                <span>Resale price ceiling enforced on-chain</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <PurchaseTicketModal
        isOpen={isPurchaseModalOpen}
        onClose={() => setIsPurchaseModalOpen(false)}
        event={event}
        onPurchased={onPurchased}
      />
    </div>
  );
}
