"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useActiveAccount } from "thirdweb/react";
import { ArrowUpDown, Calendar, CheckCircle2, Loader2, MapPin, ShieldCheck, Tag } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { WalletButton } from "@/components/auth/WalletButton";
import { EmptyState, ErrorState, LoadingState, Poster } from "@/components/ui/PageState";
import { buyResaleListing, getResaleListings } from "@/lib/api/endpoints";
import { buyResoldTicketOnChain } from "@/lib/chain";
import { useApiData } from "@/lib/useApiData";
import { toTicketView, type TicketView } from "@/lib/views";
import { errorMessage, formatDateTime, formatEth, shortAddress } from "@/lib/format";

type SortBy = "newest" | "price_asc" | "price_desc";

export default function ResaleMarketplacePage() {
  const { session } = useAuth();
  const account = useActiveAccount();
  const [sortBy, setSortBy] = useState<SortBy>("newest");
  const [buying, setBuying] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [now] = useState(() => Date.now());

  const { data, error, loading, reload } = useApiData(
    (signal) => getResaleListings({ sortBy, limit: 50 }, signal),
    [sortBy]
  );
  const listings = useMemo(() => (data?.listings ?? []).map(toTicketView), [data]);

  const handleBuy = async (listing: TicketView) => {
    if (!session || !account || listing.resalePriceEth === null) return;
    setBuying(listing.tokenId);
    setMessage(null);
    try {
      const txHash = await buyResoldTicketOnChain(account, listing.tokenId, listing.resalePriceEth);
      await buyResaleListing(session.token, { tokenId: listing.tokenId, txHash });
      setMessage({ tone: "ok", text: `Ticket #${listing.tokenId} is now in your wallet.` });
      reload();
    } catch (err) {
      setMessage({ tone: "error", text: errorMessage(err, "Purchase failed") });
    } finally {
      setBuying(null);
    }
  };

  const myWallet = session?.walletAddress.toLowerCase();

  return (
    <div className="min-h-screen py-10 px-4 sm:px-6 lg:px-8 text-[#f7f6fa]">
      <div className="max-w-7xl mx-auto space-y-8">
        {/* Header Board */}
        <div className="board-panel-strong p-6 sm:p-8 flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div>
            <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#fbbf24] block mb-2">
              Price-Capped Secondary Market
            </span>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold uppercase tracking-tight text-[#f7f6fa]">
              Resale Board
            </h1>
            <p className="text-sm text-[#d4d2e3] mt-2 max-w-xl">
              Buy tickets other attendees can no longer use. Every price is capped by the organizer and enforced by the smart contract, with payment sent directly to the seller.
            </p>
          </div>

          <div className="flex items-center gap-2 h-11 px-3 rounded-[2px] bg-[#07060c] border border-white/20 font-mono text-xs">
            <ArrowUpDown className="w-3.5 h-3.5 text-[#d8f658] shrink-0" aria-hidden="true" />
            <label htmlFor="resale-sort" className="sr-only">
              Sort resale listings
            </label>
            <select
              id="resale-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortBy)}
              className="bg-transparent text-[#f7f6fa] font-medium focus:outline-none"
            >
              <option value="newest" className="bg-[#100e1b]">Newest listings</option>
              <option value="price_asc" className="bg-[#100e1b]">Price (Low to High)</option>
              <option value="price_desc" className="bg-[#100e1b]">Price (High to Low)</option>
            </select>
          </div>
        </div>

        {!session && (
          <div className="board-panel p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
            <p className="font-mono text-xs text-[#d4d2e3]">Sign in with your wallet to purchase a resale pass.</p>
            <WalletButton />
          </div>
        )}

        {message && (
          <div
            role="status"
            className={`p-4 rounded-[2px] text-sm border font-mono ${
              message.tone === "ok"
                ? "bg-[#4ade80]/10 border-[#4ade80]/50 text-[#4ade80]"
                : "bg-[#f87171]/10 border-[#f87171]/50 text-[#f87171]"
            }`}
          >
            {message.text}
            {message.tone === "ok" && (
              <Link href="/my-tickets" className="ml-2 underline text-[#f7f6fa]">
                View my tickets
              </Link>
            )}
          </div>
        )}

        {loading && !data ? (
          <LoadingState label="Loading resale listings..." />
        ) : error ? (
          <ErrorState message={error} onRetry={reload} />
        ) : listings.length === 0 ? (
          <EmptyState
            title="No resale tickets listed"
            message="No passes are currently listed on the secondary market. Check back later or browse primary events."
          >
            <Link
              href="/"
              className="min-h-[44px] px-4 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#d8f658] hover:bg-[#c5e83a] text-[#07060c] inline-flex items-center justify-center transition-colors"
            >
              Browse Events
            </Link>
          </EmptyState>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {listings.map((listing) => {
              const isMine = myWallet === listing.ownerWallet.toLowerCase();
              const closed = listing.saleDeadline ? new Date(listing.saleDeadline).getTime() < now : false;
              return (
                <article
                  key={listing.tokenId}
                  className="flex flex-col rounded-[2px] bg-[#100e1b] border border-white/14 hover:border-white/30 transition-colors overflow-hidden"
                >
                  <div className="relative aspect-[16/10] bg-[#0b0915] border-b border-white/14">
                    <Poster src={listing.posterUrl} alt={listing.eventTitle} className="w-full h-full object-cover" />
                    <span className="absolute top-3 left-3 px-2 py-1 rounded-[2px] bg-[#07060c]/90 border border-[#fbbf24]/50 text-[#fbbf24] font-mono text-[11px] font-semibold">
                      TOKEN #{listing.tokenId}
                    </span>
                  </div>
                  <div className="flex flex-col flex-1 p-5 space-y-4">
                    <Link href={`/events/${listing.eventId}`} className="font-display text-lg font-extrabold text-[#f7f6fa] hover:text-[#d8f658] line-clamp-2 transition-colors">
                      {listing.eventTitle}
                    </Link>
                    <div className="space-y-1.5 font-mono text-xs text-[#d4d2e3]">
                      <div className="flex items-center gap-2">
                        <Calendar className="w-3.5 h-3.5 text-[#43cae8] shrink-0" aria-hidden="true" />
                        <span>{formatDateTime(listing.eventDate)}</span>
                      </div>
                      <div className="flex items-center gap-2 truncate">
                        <MapPin className="w-3.5 h-3.5 text-[#9d9bb5] shrink-0" aria-hidden="true" />
                        <span className="truncate">{listing.venue}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#fbbf24] shrink-0" aria-hidden="true" />
                        <span>Seller {shortAddress(listing.ownerWallet)}</span>
                      </div>
                    </div>
                    <div className="pt-3.5 border-t border-white/14 flex items-center justify-between gap-3 mt-auto">
                      <div>
                        <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#9d9bb5] block">
                          Resale Price
                        </span>
                        <span className="font-mono text-base font-semibold text-[#d8f658] tabular-nums inline-flex items-center gap-1">
                          <Tag className="w-3.5 h-3.5" aria-hidden="true" />
                          {formatEth(listing.resalePriceEth)} ETH
                        </span>
                        {listing.maxResalePriceEth !== null && (
                          <span className="font-mono text-[10px] text-[#fbbf24] block">
                            CAP {formatEth(listing.maxResalePriceEth)} ETH
                          </span>
                        )}
                      </div>
                      {isMine ? (
                        <Link
                          href={`/my-tickets/${encodeURIComponent(listing.tokenId)}`}
                          className="min-h-[40px] px-3.5 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#07060c] text-[#d4d2e3] border border-white/25 inline-flex items-center justify-center"
                        >
                          Your Listing
                        </Link>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleBuy(listing)}
                          disabled={!session || !account || buying !== null || closed}
                          className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#d8f658] hover:bg-[#c5e83a] text-[#07060c] disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
                        >
                          {buying === listing.tokenId ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          {closed ? "Closed" : buying === listing.tokenId ? "Buying..." : "Buy Pass"}
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
