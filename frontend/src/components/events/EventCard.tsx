"use client";

import Link from "next/link";
import { MapPin, Clock } from "lucide-react";
import type { EventView } from "@/lib/views";
import { formatEth, formatTime } from "@/lib/format";
import { Poster } from "@/components/ui/PageState";

interface EventCardProps {
  event: EventView;
}

export function EventCard({ event }: EventCardProps) {
  const { sold, soldPercent } = event;
  const date = new Date(event.eventDate);
  const month = date.toLocaleString("en-US", { month: "short" }).toUpperCase();
  const day = date.getDate();

  return (
    <article className="group flex flex-col h-full rounded-[2px] bg-[#100e1b] border border-white/14 hover:border-white/30 transition-colors duration-150 overflow-hidden">
      {/* Poster Image Container (16:10 explicit aspect ratio) */}
      <div className="relative w-full aspect-[16/10] overflow-hidden bg-[#0b0915] border-b border-white/14">
        <Poster
          src={event.posterUrl}
          alt={event.title}
          className="w-full h-full object-cover"
        />

        {/* Top-left Date + On-chain ID */}
        <div className="absolute top-3 left-3 flex items-center gap-2">
          <div className="px-2 py-1 rounded-[2px] bg-[#07060c]/90 border border-white/20 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#f7f6fa]">
            <span className="text-[#d8f658]">{month}</span> {day}
          </div>
          <span className="px-2 py-1 rounded-[2px] bg-[#07060c]/90 border border-white/14 font-mono text-[10px] uppercase tracking-[0.06em] text-[#d4d2e3]">
            #{event.onChainEventId ?? "pending"}
          </span>
        </div>

        {/* Top-right Phase Status */}
        <div className="absolute top-3 right-3">
          {event.phase === "SOLD_OUT" && (
            <span className="px-2 py-1 rounded-[2px] font-mono text-[10px] font-semibold uppercase tracking-[0.06em] bg-[#07060c]/90 text-[#f87171] border border-[#f87171]/50">
              Sold Out
            </span>
          )}
          {event.phase === "SALES_CLOSED" && (
            <span className="px-2 py-1 rounded-[2px] font-mono text-[10px] font-semibold uppercase tracking-[0.06em] bg-[#07060c]/90 text-[#fbbf24] border border-[#fbbf24]/50">
              Sales Closed
            </span>
          )}
          {event.phase === "ENDED" && (
            <span className="px-2 py-1 rounded-[2px] font-mono text-[10px] font-semibold uppercase tracking-[0.06em] bg-[#07060c]/90 text-[#9d9bb5] border border-white/20">
              Ended
            </span>
          )}
        </div>
      </div>

      {/* Content Body */}
      <div className="flex flex-col flex-1 p-5 gap-3.5">
        <div className="flex items-center gap-3 font-mono text-[11px] uppercase tracking-[0.05em] text-[#43cae8]">
          <span className="inline-flex items-center gap-1.5 truncate">
            <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            {formatTime(event.eventDate)}
          </span>
          <span className="text-white/25" aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1.5 truncate text-[#d4d2e3]">
            <MapPin className="w-3.5 h-3.5 shrink-0 text-[#9d9bb5]" aria-hidden="true" />
            <span className="truncate">{event.venue}</span>
          </span>
        </div>

        <Link href={`/events/${event.id}`} className="block">
          <h3 className="font-display text-lg font-extrabold text-[#f7f6fa] group-hover:text-[#d8f658] transition-colors line-clamp-2 leading-snug">
            {event.title}
          </h3>
        </Link>

        {/* Quota Progress Bar */}
        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
            <span className="text-[#9d9bb5] uppercase tracking-[0.05em]">Quota</span>
            <span className="text-[#f7f6fa]">
              <span className="text-[#d8f658] font-semibold">{sold}</span> / {event.totalCapacity} sold
            </span>
          </div>
          <div className="w-full h-1.5 bg-[#07060c] border border-white/10 overflow-hidden">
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
          <div className="flex justify-between font-mono text-[10px] text-[#9d9bb5] tabular-nums">
            <span>{soldPercent}% claimed</span>
            <span>{event.remainingQuota} left</span>
          </div>
        </div>

        {/* Price & Action CTA */}
        <div className="pt-3.5 border-t border-white/14 flex items-center justify-between gap-3 mt-auto">
          <div>
            <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#9d9bb5] block">
              Face Value
            </span>
            <span className="font-mono text-base font-semibold text-[#d8f658] tabular-nums">
              {event.ticketPriceEth > 0 ? `${formatEth(event.ticketPriceEth)} ETH` : "Free"}
            </span>
          </div>

          <Link
            href={`/events/${event.id}`}
            className="min-h-[40px] px-4 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#d8f658] hover:bg-[#c5e83a] text-[#07060c] inline-flex items-center justify-center transition-colors"
          >
            View Event
          </Link>
        </div>
      </div>
    </article>
  );
}
