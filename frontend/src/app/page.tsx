"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Search, SlidersHorizontal, RotateCcw, QrCode } from "lucide-react";
import { EventCard } from "@/components/events/EventCard";
import { listEvents } from "@/lib/api/endpoints";
import { toEventView } from "@/lib/views";
import { useApiData } from "@/lib/useApiData";
import { formatDate, formatEth } from "@/lib/format";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/PageState";

const AVAILABILITY_FILTERS = [
  { id: "all", label: "All Events" },
  { id: "on-sale", label: "On Sale" },
  { id: "sold-out", label: "Sold Out" },
  { id: "closed", label: "Sales Closed" },
];

export default function Home() {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [sortBy, setSortBy] = useState<"date" | "price-low" | "price-high" | "popularity">("date");

  // `all` includes drafts; only events that went live on-chain are listed.
  const { data, error, loading, reload } = useApiData(
    (signal) => listEvents({ status: "all", limit: 100 }, signal),
    []
  );
  const events = useMemo(
    () =>
      (data?.events ?? [])
        .map((e) => toEventView(e))
        .filter((e) => e.phase !== "NOT_LIVE" && e.phase !== "ENDED"),
    [data]
  );

  const filteredEvents = events.filter((event) => {
    const query = searchQuery.trim().toLowerCase();
    const matchesSearch =
      query === "" ||
      event.title.toLowerCase().includes(query) ||
      event.venue.toLowerCase().includes(query) ||
      event.description.toLowerCase().includes(query);

    let matchesCategory = true;
    if (selectedCategory === "on-sale") matchesCategory = event.phase === "ON_SALE";
    else if (selectedCategory === "sold-out") matchesCategory = event.phase === "SOLD_OUT";
    else if (selectedCategory === "closed") matchesCategory = event.phase === "SALES_CLOSED";

    return matchesSearch && matchesCategory;
  });

  const sortedEvents = [...filteredEvents].sort((a, b) => {
    if (sortBy === "date") {
      return new Date(a.eventDate).getTime() - new Date(b.eventDate).getTime();
    } else if (sortBy === "price-low") {
      return a.ticketPriceEth - b.ticketPriceEth;
    } else if (sortBy === "price-high") {
      return b.ticketPriceEth - a.ticketPriceEth;
    } else if (sortBy === "popularity") {
      return b.sold - a.sold;
    }
    return 0;
  });

  const totalMinted = events.reduce((sum, e) => sum + e.sold, 0);
  const primaryVolume = events.reduce((sum, e) => sum + e.sold * e.ticketPriceEth, 0);
  const boardEvents = events.slice(0, 3);

  const resetFilters = () => {
    setSearchQuery("");
    setSelectedCategory("all");
    setSortBy("date");
  };

  return (
    <div className="flex flex-col min-h-screen text-[#f7f6fa]">
      {/* 1. ASYMMETRIC POSTER HERO + LIVE DEPARTURE BOARD */}
      <section className="w-full border-b border-white/14 py-12 md:py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
          {/* Left Column: Poster Display & Actions */}
          <div className="lg:col-span-7 space-y-6">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded-[2px] bg-[#d8f658] text-[#07060c] font-mono text-[11px] font-semibold uppercase tracking-[0.07em]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#07060c]" aria-hidden="true" />
                On-Chain Ticketing
              </span>
              <span className="font-mono text-xs uppercase tracking-[0.06em] text-[#d4d2e3]">
                {loading && !data
                  ? "Syncing live events..."
                  : `${events.length} Live ${events.length === 1 ? "Event" : "Events"} · Resale Cap Enforced`}
              </span>
            </div>

            <h1 className="font-display text-5xl sm:text-6xl lg:text-7xl font-extrabold uppercase leading-[0.96] tracking-[-0.025em]">
              <span className="block text-[#f7f6fa]">Own</span>
              <span className="block hero-title-outline">Your Live</span>
              <span className="block text-[#d8f658]">Entry Pass</span>
            </h1>

            <p className="text-base text-[#d4d2e3] max-w-xl leading-relaxed">
              ERC-721 event tickets with organizer-enforced resale price caps and 30-second wallet-signed QR codes built for dark venue gates.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <a
                href="#catalogue"
                className="min-h-[46px] px-6 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#d8f658] hover:bg-[#c5e83a] text-[#07060c] inline-flex items-center justify-center transition-colors"
              >
                Browse Events
              </a>
              <Link
                href="/resale"
                className="min-h-[46px] px-6 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#100e1b] hover:bg-[#171426] text-[#f7f6fa] border border-white/28 hover:border-[#d8f658] hover:text-[#d8f658] inline-flex items-center justify-center transition-colors"
              >
                View Resale Board
              </Link>
              <Link
                href="/organizer/events/new"
                className="min-h-[46px] px-5 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-transparent hover:bg-white/10 text-[#d4d2e3] hover:text-[#f7f6fa] border border-white/14 inline-flex items-center justify-center transition-colors"
              >
                Create Event
              </Link>
            </div>

            <div className="flex flex-wrap gap-2.5 pt-2">
              <span className="px-2.5 py-1.5 rounded-[2px] bg-[#100e1b]/85 border border-white/14 font-mono text-[11px] uppercase tracking-[0.06em] text-[#d4d2e3]">
                <strong className="text-[#43cae8] font-semibold">ERC-721</strong> Ownership
              </span>
              <span className="px-2.5 py-1.5 rounded-[2px] bg-[#100e1b]/85 border border-white/14 font-mono text-[11px] uppercase tracking-[0.06em] text-[#d4d2e3]">
                <strong className="text-[#43cae8] font-semibold">Max 4</strong> Per Wallet
              </span>
              <span className="px-2.5 py-1.5 rounded-[2px] bg-[#100e1b]/85 border border-white/14 font-mono text-[11px] uppercase tracking-[0.06em] text-[#d4d2e3]">
                <strong className="text-[#43cae8] font-semibold">30s</strong> Signed Gate QR
              </span>
            </div>
          </div>

          {/* Right Column: Live Departure Board + Acid-Lime Signal Card */}
          <div className="lg:col-span-5 space-y-5">
            <div className="board-panel-strong overflow-hidden" aria-label="Live Ticket Price Board">
              <div className="px-5 py-4 border-b border-white/14 flex items-center justify-between gap-3">
                <span className="font-display text-sm font-extrabold uppercase tracking-[0.04em] text-[#f7f6fa]">
                  Live Ticket Board
                </span>
                <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#9d9bb5]">
                  {loading && !data ? "Loading..." : `${events.length} Active`}
                </span>
              </div>

              {loading && !data ? (
                <div className="p-5 font-mono text-xs text-[#9d9bb5]">Loading live event inventory...</div>
              ) : boardEvents.length === 0 ? (
                <div className="p-5 font-mono text-xs text-[#9d9bb5]">
                  No live on-chain events yet. Deploy one in Organizer Studio.
                </div>
              ) : (
                <ul className="divide-y divide-white/14">
                  {boardEvents.map((evt, idx) => {
                    const priceTone =
                      idx === 0 ? "text-[#f7f6fa]" : idx === 1 ? "text-[#d8f658]" : "text-[#43cae8]";
                    return (
                      <li key={evt.id}>
                        <Link
                          href={`/events/${evt.id}`}
                          className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-[#171426] transition-colors"
                        >
                          <div className="min-w-0">
                            <span className="font-mono text-xs font-semibold uppercase text-[#f7f6fa] block truncate">
                              {evt.title}
                            </span>
                            <span className="font-mono text-[11px] text-[#9d9bb5] block truncate mt-0.5">
                              {evt.venue} · {formatDate(evt.eventDate)}
                            </span>
                          </div>
                          <div className={`font-mono text-base font-semibold tabular-nums text-right shrink-0 ${priceTone}`}>
                            {evt.ticketPriceEth > 0 ? `${formatEth(evt.ticketPriceEth)} ETH` : "FREE"}
                            <span className="block text-[10px] font-normal text-[#9d9bb5]">
                              {evt.remainingQuota > 0 ? `${evt.remainingQuota} left` : "SOLD OUT"}
                            </span>
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}

              <div className="px-5 py-3 bg-[#0b0913] border-t border-white/14 flex flex-wrap items-center gap-2.5 font-mono text-[11px] text-[#d4d2e3]">
                <span className="px-2 py-0.5 rounded-[2px] bg-[#d8f658] text-[#07060c] font-semibold uppercase tracking-[0.06em]">
                  Cap Rule
                </span>
                <span>Organizer resale ceiling enforced by contract</span>
              </div>
            </div>

            {/* Acid-Lime Gate Protocol Callout */}
            <div className="rounded-[2px] bg-[#d8f658] text-[#07060c] p-5 space-y-3">
              <div className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#1f2410]">
                <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Gate Protocol · Dark-Venue Ready</span>
              </div>
              <h2 className="font-display text-xl font-extrabold uppercase leading-tight text-[#07060c]">
                30-Second Rotating Entry QR
              </h2>
              <p className="text-sm text-[#1f2410] leading-snug">
                Every pass signs a fresh wallet challenge every 30 seconds inside a high-contrast optical frame so screenshots cannot be reused at the door.
              </p>
              <div className="flex flex-wrap gap-2.5 pt-1">
                <Link
                  href="/my-tickets"
                  className="min-h-[40px] px-4 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#07060c] text-[#d8f658] hover:bg-[#1a1829] inline-flex items-center justify-center transition-colors"
                >
                  Open My Passes
                </Link>
                <Link
                  href="/organizer/scanner"
                  className="min-h-[40px] px-4 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] border border-[#07060c]/45 text-[#07060c] hover:bg-[#07060c]/10 inline-flex items-center justify-center transition-colors"
                >
                  Gate Scanner
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. LIVE METRICS STRIP (REAL ON-CHAIN DATA ONLY) */}
      <section className="w-full border-b border-white/14 bg-[#07060c]/75 py-6">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="board-panel p-4">
            <div className="font-mono text-2xl sm:text-3xl font-semibold text-[#f7f6fa] tabular-nums">
              {formatEth(primaryVolume)} ETH
            </div>
            <div className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#9d9bb5] mt-1">
              Primary Sales Volume
            </div>
          </div>
          <div className="board-panel p-4">
            <div className="font-mono text-2xl sm:text-3xl font-semibold text-[#d8f658] tabular-nums">
              {totalMinted.toLocaleString()}
            </div>
            <div className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#9d9bb5] mt-1">
              Tickets Minted
            </div>
          </div>
          <div className="board-panel p-4">
            <div className="font-mono text-2xl sm:text-3xl font-semibold text-[#43cae8] tabular-nums">
              {events.length}
            </div>
            <div className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#9d9bb5] mt-1">
              Live Events
            </div>
          </div>
          <div className="board-panel p-4">
            <div className="font-mono text-2xl sm:text-3xl font-semibold text-[#f7f6fa] tabular-nums">
              4
            </div>
            <div className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#9d9bb5] mt-1">
              Max Passes Per Wallet
            </div>
          </div>
        </div>
      </section>

      {/* 3. EVENTS CATALOGUE */}
      <section id="catalogue" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 w-full space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#d8f658] block mb-1.5">
              Primary Mint &amp; Discovery
            </span>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold uppercase text-[#f7f6fa]">
              Upcoming Events
            </h2>
          </div>
          <p className="font-mono text-xs text-[#9d9bb5]">
            Showing {sortedEvents.length} of {events.length} live events
          </p>
        </div>

        {/* Filter Toolbar */}
        <div className="board-panel p-4 space-y-4">
          <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
            <div className="relative flex-1">
              <label htmlFor="catalogue-search" className="sr-only">
                Search events, venues, or descriptions
              </label>
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#9d9bb5]" aria-hidden="true" />
              <input
                id="catalogue-search"
                type="search"
                placeholder="Search events, venues, or descriptions..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full h-11 pl-10 pr-16 rounded-[2px] bg-[#07060c] border border-white/14 text-sm text-[#f7f6fa] placeholder-[#9d9bb5] focus:outline-none focus:border-[#d8f658] transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[11px] uppercase text-[#9d9bb5] hover:text-[#d8f658]"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 h-11 px-3 rounded-[2px] bg-[#07060c] border border-white/14 font-mono text-xs text-[#d4d2e3]">
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#d8f658] shrink-0" aria-hidden="true" />
              <label htmlFor="catalogue-sort" className="text-[#9d9bb5] uppercase text-[11px] hidden sm:inline">
                Sort:
              </label>
              <select
                id="catalogue-sort"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="bg-transparent text-[#f7f6fa] font-medium focus:outline-none w-full"
              >
                <option value="date" className="bg-[#100e1b]">Date (Soonest)</option>
                <option value="price-low" className="bg-[#100e1b]">Price (Low to High)</option>
                <option value="price-high" className="bg-[#100e1b]">Price (High to Low)</option>
                <option value="popularity" className="bg-[#100e1b]">Popularity / Quota</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Availability Filters">
            {AVAILABILITY_FILTERS.map((cat) => {
              const isActive = selectedCategory === cat.id;
              return (
                <button
                  type="button"
                  key={cat.id}
                  aria-pressed={isActive}
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`min-h-[38px] px-3.5 rounded-[2px] font-mono text-[11px] uppercase tracking-[0.06em] border transition-colors ${
                    isActive
                      ? "bg-[#d8f658] text-[#07060c] border-[#d8f658] font-semibold"
                      : "bg-[#07060c] text-[#d4d2e3] border-white/14 hover:border-white/30 hover:text-[#f7f6fa]"
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Events Grid / States */}
        {loading && !data ? (
          <LoadingState label="Loading on-chain events..." />
        ) : error ? (
          <ErrorState message={error} onRetry={reload} />
        ) : sortedEvents.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {sortedEvents.map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
          </div>
        ) : (
          <EmptyState
            title="No events match your filters"
            message="Adjust your search query or reset availability filters to inspect all live events."
          >
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#d8f658] hover:bg-[#c5e83a] text-[#07060c] transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Reset Filters
            </button>
          </EmptyState>
        )}
      </section>
    </div>
  );
}
