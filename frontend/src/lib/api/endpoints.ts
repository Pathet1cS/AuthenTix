import { apiRequest } from './client';
import type {
  ApiEvent,
  ApiEventDetail,
  ApiHistoryItem,
  ApiTicket,
  ApiTransaction,
  OrganizerAnalytics,
  Pagination,
  PurchaseEligibility,
  PurchaseResult,
  SyncStatus,
  TxStatus,
  TxType,
  VerifyResult,
} from './types';
import type { QrPayload } from '../qr';

type Token = string | null | undefined;

// ---- Events -------------------------------------------------------------

export function listEvents(
  query: { status?: 'active' | 'soldout' | 'ended' | 'all'; page?: number; limit?: number; search?: string } = {},
  signal?: AbortSignal,
) {
  return apiRequest<{ events: ApiEvent[]; pagination: Pagination }>('/api/events', { query, signal });
}

export function getEvent(id: string, signal?: AbortSignal) {
  return apiRequest<ApiEventDetail>(`/api/events/${encodeURIComponent(id)}`, { signal });
}

/** Multipart: text fields plus an optional `poster` image file. */
export function createEvent(token: Token, form: FormData) {
  return apiRequest<ApiEvent>('/api/events', { method: 'POST', token, body: form });
}

// ---- Tickets ------------------------------------------------------------

export function getMyTickets(
  token: Token,
  query: { status?: 'all' | 'active' | 'resale' | 'used'; page?: number; limit?: number } = {},
  signal?: AbortSignal,
) {
  return apiRequest<{ tickets: ApiTicket[]; pagination: Pagination }>('/api/tickets/my', {
    token,
    query,
    signal,
  });
}

/** Every ticket the wallet owns; the API caps a page at 50. */
export async function getAllMyTickets(token: Token, signal?: AbortSignal): Promise<ApiTicket[]> {
  const all: ApiTicket[] = [];
  for (let page = 1; ; page++) {
    const { tickets, pagination } = await getMyTickets(token, { page, limit: 50 }, signal);
    all.push(...tickets);
    if (page >= pagination.totalPages || tickets.length === 0) return all;
  }
}

export function getTicketHistory(tokenId: string, signal?: AbortSignal) {
  return apiRequest<{ tokenId: string; history: ApiHistoryItem[] }>(
    `/api/tickets/${encodeURIComponent(tokenId)}/history`,
    { signal },
  );
}

export function getPurchaseEligibility(token: Token, eventId: string) {
  return apiRequest<PurchaseEligibility>(
    `/api/tickets/purchase/eligibility/${encodeURIComponent(eventId)}`,
    { token },
  );
}

export function purchaseTicket(token: Token, body: { eventId: string; paymentTxHash?: string }) {
  return apiRequest<PurchaseResult>('/api/tickets/purchase', { method: 'POST', token, body });
}

/** `eventId` binds the scan to one event; the backend rejects tickets of any other event. */
export function verifyTicket(token: Token, payload: QrPayload, eventId: string) {
  return apiRequest<VerifyResult>('/api/tickets/verify', { method: 'POST', token, body: { ...payload, eventId } });
}

// ---- Resale -------------------------------------------------------------

export function getResaleListings(
  query: { eventId?: string; sortBy?: 'price_asc' | 'price_desc' | 'newest'; page?: number; limit?: number } = {},
  signal?: AbortSignal,
) {
  return apiRequest<{ listings: ApiTicket[]; pagination: Pagination }>('/api/tickets/resale', {
    query,
    signal,
  });
}

export function createResaleListing(token: Token, body: { tokenId: string; price: number; txHash: string }) {
  return apiRequest<ApiTicket>('/api/tickets/resell', { method: 'POST', token, body });
}

export function cancelResaleListing(token: Token, tokenId: string, txHash: string) {
  return apiRequest<ApiTicket>(`/api/tickets/resell/${encodeURIComponent(tokenId)}`, {
    method: 'DELETE',
    token,
    body: { txHash },
  });
}

export function buyResaleListing(token: Token, body: { tokenId: string; txHash: string }) {
  return apiRequest<ApiTicket>('/api/tickets/resell/purchase', { method: 'POST', token, body });
}

// ---- Organizer / admin --------------------------------------------------

export function getOrganizerAnalytics(token: Token, signal?: AbortSignal) {
  return apiRequest<OrganizerAnalytics>('/api/organizer/analytics', { token, signal });
}

export function getAdminTransactions(
  token: Token,
  query: { type?: TxType; status?: TxStatus; page?: number; limit?: number } = {},
  signal?: AbortSignal,
) {
  return apiRequest<{ transactions: ApiTransaction[]; pagination: Pagination }>(
    '/api/admin/transactions',
    { token, query, signal },
  );
}

export function getSyncStatus(token: Token, signal?: AbortSignal) {
  return apiRequest<SyncStatus>('/api/admin/sync-status', { token, signal });
}

export function requestResync(token: Token, fromBlock: number) {
  return apiRequest<{ resyncFromBlock: number }>('/api/admin/sync/resync', {
    method: 'POST',
    token,
    body: { fromBlock },
  });
}
