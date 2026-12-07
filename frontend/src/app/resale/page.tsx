"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useActiveAccount } from "thirdweb/react";
import { ArrowUpDown, Calendar, CheckCircle2, Loader2, MapPin, Repeat, ShieldCheck, Tag } from "lucide-react";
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
    <div className="min-h-screen bg-[#07090E] py-10 px-4 sm:px-6 lg:px-8 text-white">
      <div className="max-w-7xl mx-auto space-y-8">
        <div className="relative rounded-3xl bg-gradient-to-r from-amber-950/30 via-gray-900/80 to-cyan-950/40 border border-amber-500/20 p-6 sm:p-8 overflow-hidden">
          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div>
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/30 mb-3">
                <Repeat className="w-3.5 h-3.5" />
                <span>Price-Capped Secondary Market</span>
              </div>
              <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">Resale Marketplace</h1>
              <p className="text-sm text-gray-400 mt-2 max-w-xl">
                Buy tickets other fans can no longer use. Every price is capped by the organizer and enforced by the
                smart contract, and payment goes straight to the seller.
              </p>
            </div>
            <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-gray-900/90 border border-gray-800 text-xs">
              <ArrowUpDown className="w-3.5 h-3.5 text-amber-400" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortBy)}
                className="bg-transparent text-white font-medium focus:outline-none cursor-pointer"
              >
                <option value="newest" className="bg-[#0B0F17]">Newest listings</option>
                <option value="price_asc" className="bg-[#0B0F17]">Price (Low to High)</option>
                <option value="price_desc" className="bg-[#0B0F17]">Price (High to Low)</option>
              </select>
            </div>
          </div>
        </div>

        {!session && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-4 rounded-2xl bg-[#0B0F17] border border-gray-800">
            <p className="text-xs text-gray-400">Sign in to buy a resale ticket.</p>
            <WalletButton />
          </div>
        )}

        {message && (
          <div
            className={`p-4 rounded-2xl text-sm border ${
              message.tone === "ok"
                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-200"
                : "bg-rose-500/10 border-rose-500/30 text-rose-200"
            }`}
          >
            {message.text}
            {message.tone === "ok" && (
              <Link href="/my-tickets" className="ml-2 underline">
                View my tickets
              </Link>
            )}
          </div>
        )}

        {loading && !data ? (
          <LoadingState label="Loading listings…" />
        ) : error ? (
          <ErrorState message={error} onRetry={reload} />
        ) : listings.length === 0 ? (
          <EmptyState title="No tickets listed" message="Nobody is reselling a ticket right now. Check back later." />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {listings.map((listing) => {
              const isMine = myWallet === listing.ownerWallet.toLowerCase();
              const closed = listing.saleDeadline ? new Date(listing.saleDeadline).getTime() < now : false;
              return (
                <div
                  key={listing.tokenId}
                  className="flex flex-col rounded-3xl bg-[#0B0F17] border border-gray-800/80 hover:border-amber-500/40 transition-colors overflow-hidden"
                >
                  <div className="relative h-44 bg-gray-900">
                    <Poster src={listing.posterUrl} alt={listing.eventTitle} className="w-full h-full object-cover" />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0B0F17] to-transparent" />
                    <span className="absolute top-3 left-3 px-3 py-1 rounded-xl bg-black/80 border border-amber-500/30 text-amber-400 text-xs font-mono font-bold">
                      NFT #{listing.tokenId}
                    </span>
                  </div>
                  <div className="flex flex-col flex-1 p-5 space-y-4">
                    <Link href={`/events/${listing.eventId}`} className="text-base font-bold hover:text-amber-400 line-clamp-2">
                      {listing.eventTitle}
                    </Link>
                    <div className="space-y-1.5 text-xs text-gray-400">
                      <div className="flex items-center gap-2">
                        <Calendar className="w-3.5 h-3.5 text-emerald-400" />
                        <span>{formatDateTime(listing.eventDate)}</span>
                      </div>
                      <div className="flex items-center gap-2 truncate">
                        <MapPin className="w-3.5 h-3.5 text-cyan-400" />
                        <span className="truncate">{listing.venue}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
                        <span>Seller {shortAddress(listing.ownerWallet)}</span>
                      </div>
                    </div>
                    <div className="pt-3 border-t border-gray-800/60 flex items-center justify-between mt-auto">
                      <div>
                        <span className="text-xs text-gray-400 block">Price</span>
                        <span className="text-base font-bold text-amber-400 flex items-center gap-1">
                          <Tag className="w-3.5 h-3.5" />
                          {formatEth(listing.resalePriceEth)} ETH
                        </span>
                        {listing.maxResalePriceEth !== null && (
                          <span className="text-[10px] text-gray-500">Cap {formatEth(listing.maxResalePriceEth)} ETH</span>
                        )}
                      </div>
                      {isMine ? (
                        <Link
                          href={`/my-tickets/${encodeURIComponent(listing.tokenId)}`}
                          className="px-4 py-2 rounded-xl text-xs font-semibold bg-gray-900 text-gray-300 border border-gray-700"
                        >
                          Your listing
                        </Link>
                      ) : (
                        <button
                          onClick={() => handleBuy(listing)}
                          disabled={!session || !account || buying !== null || closed}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-black disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          {buying === listing.tokenId ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          {closed ? "Sales closed" : buying === listing.tokenId ? "Buying…" : "Buy Ticket"}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
