"use client";

import React, { useMemo, useState } from "react";
import { TicketCard } from "@/components/tickets/TicketCard";
import { DynamicQRModal } from "@/components/tickets/DynamicQRModal";
import { useAuth } from "@/components/auth/AuthProvider";
import { getAllMyTickets } from "@/lib/api/endpoints";
import { toTicketView, type TicketView } from "@/lib/views";
import { useApiData } from "@/lib/useApiData";
import { EmptyState, ErrorState, LoadingState, SignInRequired } from "@/components/ui/PageState";
import { Search } from "lucide-react";

type FilterTab = "ALL" | "ACTIVE" | "RESALE" | "USED";

export default function MyTicketsPage() {
  const [activeTab, setActiveTab] = useState<FilterTab>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedTicket, setSelectedTicket] = useState<TicketView | null>(null);
  const [isQRModalOpen, setIsQRModalOpen] = useState<boolean>(false);

  const { session, status } = useAuth();
  const token = session?.token;
  const { data, error, loading, reload } = useApiData(
    (signal) => getAllMyTickets(token, signal),
    [token],
    Boolean(token)
  );
  const MY_TICKETS = useMemo(() => (data ?? []).map(toTicketView), [data]);

  const activeCount = MY_TICKETS.filter((t) => t.status === "ACTIVE").length;
  const resaleCount = MY_TICKETS.filter((t) => t.status === "RESALE").length;
  const usedCount = MY_TICKETS.filter((t) => t.status === "USED").length;

  const filteredTickets = MY_TICKETS.filter((ticket) => {
    if (activeTab === "ACTIVE" && ticket.status !== "ACTIVE") return false;
    if (activeTab === "RESALE" && ticket.status !== "RESALE") return false;
    if (activeTab === "USED" && ticket.status !== "USED") return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchTitle = ticket.eventTitle.toLowerCase().includes(q);
      const matchVenue = ticket.venue.toLowerCase().includes(q);
      const matchToken = ticket.tokenId.toLowerCase().includes(q.replace(/^#/, ""));
      return matchTitle || matchVenue || matchToken;
    }

    return true;
  });

  const handleShowQR = (ticket: TicketView) => {
    setSelectedTicket(ticket);
    setIsQRModalOpen(true);
  };

  return (
    <div className="min-h-screen py-10 px-4 sm:px-6 lg:px-8 text-[#f7f6fa]">
      <div className="max-w-7xl mx-auto space-y-8">
        {/* Vault Header Board */}
        <div className="board-panel-strong p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#d8f658] block mb-2">
              Wallet Pass Vault
            </span>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold uppercase tracking-tight text-[#f7f6fa]">
              My Tickets
            </h1>
            <p className="text-sm text-[#d4d2e3] mt-2 max-w-xl">
              Your ERC-721 event passes. Open the 30-second rotating QR at the venue gate or list eligible passes within the organizer resale cap.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 shrink-0">
            <div className="px-4 py-3 rounded-[2px] bg-[#07060c] border border-white/14 text-center min-w-[92px]">
              <span className="font-mono text-2xl font-semibold text-[#d8f658] tabular-nums block leading-tight">
                {activeCount}
              </span>
              <span className="font-mono text-[10px] uppercase tracking-[0.05em] text-[#9d9bb5]">
                Active
              </span>
            </div>
            <div className="px-4 py-3 rounded-[2px] bg-[#07060c] border border-white/14 text-center min-w-[92px]">
              <span className="font-mono text-2xl font-semibold text-[#fbbf24] tabular-nums block leading-tight">
                {resaleCount}
              </span>
              <span className="font-mono text-[10px] uppercase tracking-[0.05em] text-[#9d9bb5]">
                Resale
              </span>
            </div>
            <div className="px-4 py-3 rounded-[2px] bg-[#07060c] border border-white/14 text-center min-w-[92px]">
              <span className="font-mono text-2xl font-semibold text-[#f7f6fa] tabular-nums block leading-tight">
                {MY_TICKETS.length}
              </span>
              <span className="font-mono text-[10px] uppercase tracking-[0.05em] text-[#9d9bb5]">
                Total
              </span>
            </div>
          </div>
        </div>

        {/* Filter Toolbar */}
        <div className="board-panel p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Ticket Status Filter">
            {(
              [
                { id: "ALL", label: `All (${MY_TICKETS.length})` },
                { id: "ACTIVE", label: `Active (${activeCount})` },
                { id: "RESALE", label: `Resale (${resaleCount})` },
                { id: "USED", label: `Used (${usedCount})` },
              ] as const
            ).map((tab) => (
              <button
                type="button"
                key={tab.id}
                aria-pressed={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[38px] px-3.5 rounded-[2px] font-mono text-[11px] uppercase tracking-[0.06em] border transition-colors ${
                  activeTab === tab.id
                    ? "bg-[#d8f658] text-[#07060c] border-[#d8f658] font-semibold"
                    : "bg-[#07060c] text-[#d4d2e3] border-white/14 hover:border-white/30"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <label htmlFor="my-tickets-search" className="sr-only">
              Search event, venue, or token ID
            </label>
            <Search className="w-4 h-4 text-[#9d9bb5] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              id="my-tickets-search"
              type="search"
              placeholder="Search event, venue, or token..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-10 pl-9 pr-3 rounded-[2px] bg-[#07060c] border border-white/14 text-xs text-[#f7f6fa] placeholder-[#9d9bb5] focus:outline-none focus:border-[#d8f658] transition-colors"
            />
          </div>
        </div>

        {/* Gallery Grid */}
        {!session ? (
          status === "signing-in" ? (
            <LoadingState label="Signing in..." />
          ) : (
            <SignInRequired message="Sign in with your wallet to view your ERC-721 tickets." />
          )
        ) : loading && !data ? (
          <LoadingState label="Loading your tickets..." />
        ) : error ? (
          <ErrorState message={error} onRetry={reload} />
        ) : filteredTickets.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredTickets.map((ticket) => (
              <TicketCard key={ticket.tokenId} ticket={ticket} onShowQR={handleShowQR} />
            ))}
          </div>
        ) : (
          <EmptyState
            title="No tickets found"
            message="No passes match your active filter or search query."
          >
            <button
              type="button"
              onClick={() => {
                setActiveTab("ALL");
                setSearchQuery("");
              }}
              className="min-h-[44px] px-4 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#d8f658] hover:bg-[#c5e83a] text-[#07060c] transition-colors"
            >
              Reset Filters
            </button>
          </EmptyState>
        )}
      </div>

      <DynamicQRModal
        isOpen={isQRModalOpen}
        onClose={() => setIsQRModalOpen(false)}
        ticket={selectedTicket}
      />
    </div>
  );
}
