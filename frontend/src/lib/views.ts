// Maps API documents to what the pages render.

import type { ApiEvent, ApiEventDetail, ApiTicket } from './api/types.ts';
import { eventPhase, ipfsToHttp, ticketState, type EventPhase, type TicketState } from './format.ts';

export interface EventView {
  id: string;
  title: string;
  description: string;
  venue: string;
  eventDate: string;
  saleDeadline: string;
  ticketPriceEth: number;
  maxResalePriceEth: number;
  totalCapacity: number;
  remainingQuota: number;
  sold: number;
  soldPercent: number;
  posterUrl: string;
  posterCid: string;
  metadataCid: string;
  onChainEventId: number | null;
  onChainTxHash: string;
  phase: EventPhase;
  payeeWallet: string | null;
}

export function toEventView(e: ApiEvent | ApiEventDetail, nowMs = Date.now()): EventView {
  const sold = Math.max(0, e.totalCapacity - e.remainingQuota);
  return {
    id: e._id,
    title: e.name,
    description: e.description,
    venue: e.location,
    eventDate: e.eventDate,
    saleDeadline: e.saleDeadline,
    ticketPriceEth: e.ticketPrice,
    maxResalePriceEth: e.maxResalePrice,
    totalCapacity: e.totalCapacity,
    remainingQuota: e.remainingQuota,
    sold,
    soldPercent: e.totalCapacity > 0 ? Math.min(100, Math.round((sold / e.totalCapacity) * 100)) : 0,
    posterUrl: ipfsToHttp(e.posterCID),
    posterCid: e.posterCID,
    metadataCid: e.metadataCID,
    onChainEventId: e.onChainEventId ?? null,
    onChainTxHash: e.onChainTxHash ?? '',
    phase: eventPhase(e, nowMs),
    payeeWallet: 'payeeWallet' in e ? e.payeeWallet : null,
  };
}

export interface TicketView {
  tokenId: string;
  eventId: string;
  eventTitle: string;
  eventDate: string;
  venue: string;
  posterUrl: string;
  ownerWallet: string;
  status: TicketState;
  resalePriceEth: number | null;
  maxResalePriceEth: number | null;
  saleDeadline: string | null;
  mintTxHash: string;
  tokenURI: string;
  mintedAt: string;
  usedAt: string | null;
}

export function toTicketView(t: ApiTicket): TicketView {
  const ev = t.eventId;
  return {
    tokenId: t.tokenId,
    eventId: ev?._id ?? '',
    eventTitle: ev?.name ?? 'Unknown event',
    eventDate: ev?.eventDate ?? '',
    venue: ev?.location ?? '',
    posterUrl: ipfsToHttp(ev?.posterCID),
    ownerWallet: t.ownerWallet,
    status: ticketState(t),
    resalePriceEth: t.resalePrice,
    maxResalePriceEth: ev?.maxResalePrice ?? null,
    saleDeadline: ev?.saleDeadline ?? null,
    mintTxHash: t.mintTxHash,
    tokenURI: t.tokenURI,
    mintedAt: t.createdAt,
    usedAt: t.usedAt,
  };
}

/** Validates a resale price against the event cap before any tx is signed. */
export function resalePriceError(price: number, maxResalePriceEth: number | null): string | null {
  if (!Number.isFinite(price) || price <= 0) return 'Enter a price above 0';
  if (maxResalePriceEth !== null && price > maxResalePriceEth) {
    return `Price exceeds the ${maxResalePriceEth} ETH resale cap`;
  }
  return null;
}
