"use client";

import React from "react";
import Link from "next/link";
import { QrCode, MapPin, Calendar, ExternalLink, Tag } from "lucide-react";
import type { TicketView } from "@/lib/views";
import { formatDateTime, formatEth } from "@/lib/format";
import { Poster } from "@/components/ui/PageState";

interface TicketCardProps {
  ticket: TicketView;
  onShowQR: (ticket: TicketView) => void;
}

export function TicketCard({ ticket, onShowQR }: TicketCardProps) {
  const getStatusBadge = (status: TicketView["status"]) => {
    switch (status) {
      case "ACTIVE":
        return (
          <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-[2px] font-mono text-[10px] font-semibold uppercase tracking-[0.06em] bg-[#07060c]/90 text-[#4ade80] border border-[#4ade80]/50">
            <span className="h-1.5 w-1.5 rounded-full bg-[#4ade80]" aria-hidden="true" />
            Active Pass
          </span>
        );
      case "RESALE":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-[2px] font-mono text-[10px] font-semibold uppercase tracking-[0.06em] bg-[#07060c]/90 text-[#fbbf24] border border-[#fbbf24]/50">
            <Tag className="w-3 h-3" aria-hidden="true" />
            Listed ({formatEth(ticket.resalePriceEth)} ETH)
          </span>
        );
      case "USED":
        return (
          <span className="inline-flex items-center px-2 py-1 rounded-[2px] font-mono text-[10px] font-semibold uppercase tracking-[0.06em] bg-[#07060c]/90 text-[#f87171] border border-[#f87171]/45">
            Used
          </span>
        );
      default:
        return null;
    }
  };

  const cleanId = encodeURIComponent(ticket.tokenId);

  return (
    <article className="flex flex-col rounded-[2px] bg-[#100e1b] border border-white/14 hover:border-white/30 transition-colors duration-150 overflow-hidden">
      {/* Poster (16:10) */}
      <div className="relative w-full aspect-[16/10] overflow-hidden bg-[#0b0915] border-b border-white/14">
        <Poster
          src={ticket.posterUrl}
          alt={ticket.eventTitle}
          className="w-full h-full object-cover"
        />

        <div className="absolute top-3 left-3 px-2 py-1 rounded-[2px] bg-[#07060c]/90 border border-[#d8f658]/50 text-[#d8f658] font-mono text-[11px] font-semibold">
          TOKEN #{ticket.tokenId}
        </div>

        <div className="absolute top-3 right-3">{getStatusBadge(ticket.status)}</div>
      </div>

      {/* Ticket Body Content */}
      <div className="flex flex-col flex-1 p-5 gap-4">
        <Link href={`/my-tickets/${cleanId}`} className="block">
          <h3 className="font-display text-base font-extrabold text-[#f7f6fa] hover:text-[#d8f658] transition-colors line-clamp-2 leading-snug">
            {ticket.eventTitle}
          </h3>
        </Link>

        <div className="space-y-1.5 font-mono text-xs text-[#d4d2e3] border-y border-white/14 py-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-3.5 h-3.5 text-[#43cae8] shrink-0" aria-hidden="true" />
            <span>{formatDateTime(ticket.eventDate)}</span>
          </div>
          <div className="flex items-center gap-2 truncate">
            <MapPin className="w-3.5 h-3.5 text-[#9d9bb5] shrink-0" aria-hidden="true" />
            <span className="truncate">{ticket.venue}</span>
          </div>
        </div>

        <div className="flex items-center gap-2 pt-1 mt-auto">
          {ticket.status === "ACTIVE" && (
            <button
              type="button"
              onClick={() => onShowQR(ticket)}
              className="flex-1 min-h-[44px] px-3 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#d8f658] hover:bg-[#c5e83a] text-[#07060c] inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <QrCode className="w-4 h-4" aria-hidden="true" />
              <span>Entry QR</span>
            </button>
          )}

          <Link
            href={`/my-tickets/${cleanId}`}
            className="min-h-[44px] px-3.5 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#07060c] text-[#f7f6fa] hover:border-[#d8f658] hover:text-[#d8f658] border border-white/25 inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <span>Details</span>
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </article>
  );
}
