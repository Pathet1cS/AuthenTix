// Shapes the Express API returns (Mongo documents serialised to JSON).

export type EventStatus = 'draft' | 'active' | 'soldout' | 'ended' | 'cancelled';

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ApiEvent {
  _id: string;
  organizerId: string;
  name: string;
  description: string;
  location: string;
  eventDate: string;
  ticketPrice: number;
  maxResalePrice: number;
  saleDeadline: string;
  totalCapacity: number;
  remainingQuota: number;
  posterCID: string;
  metadataCID: string;
  onChainEventId?: number;
  onChainTxHash?: string;
  status: EventStatus;
  createdAt?: string;
}

export interface ApiEventDetail extends ApiEvent {
  /** Organizer wallet that receives primary-sale payments. */
  payeeWallet: string | null;
}

export interface ApiTicket {
  _id: string;
  tokenId: string;
  /** Populated by the API; null if the event was deleted. */
  eventId: ApiEvent | null;
  ownerWallet: string;
  tokenURI: string;
  mintTxHash: string;
  lastTransferTxHash: string;
  blockNumber: number;
  isUsed: boolean;
  usedAt: string | null;
  isListed: boolean;
  resalePrice: number | null;
  listingTxHash: string;
  createdAt: string;
  updatedAt: string;
}

export type TxType = 'mint' | 'transfer' | 'resell' | 'redeem';
export type TxStatus = 'SUCCESS' | 'PENDING_MINT' | 'FAILED';

export interface ApiHistoryItem {
  txHash: string;
  type: TxType;
  fromWallet: string;
  toWallet: string;
  price: number;
  timestamp: string;
}

export interface ApiTransaction extends ApiHistoryItem {
  _id: string;
  tokenId: string;
  status: TxStatus;
  paymentTxHash?: string;
  eventId?: string;
}

export interface PurchaseEligibility {
  eventId: string;
  held: number;
  maxPerWallet: number;
  canPurchase: boolean;
  reason: string | null;
  ticketPrice: number;
  payeeWallet: string | null;
}

export interface PurchaseResult {
  tokenId: string;
  txHash: string;
}

export interface VerifyResult {
  tokenId: string;
  isUsed: true;
  usedAt: string;
  txHash: string;
}

export interface OrganizerEventStats {
  id: string;
  name: string;
  status: EventStatus;
  eventDate: string;
  posterCID: string;
  ticketPrice: number;
  totalCapacity: number;
  remainingQuota: number;
  ticketsSold: number;
  revenue: number;
  checkedIn: number;
  /** 0..1 */
  attendanceRate: number;
}

export interface OrganizerAnalytics {
  totals: {
    events: number;
    ticketsSold: number;
    revenue: number;
    checkedIn: number;
    attendanceRate: number;
  };
  events: OrganizerEventStats[];
  recentCheckIns: {
    tokenId: string;
    eventId: string;
    eventName: string;
    wallet: string;
    usedAt: string | null;
    txHash: string;
  }[];
}

export interface SyncStatus {
  lastProcessedBlock: number | null;
  lastSyncedAt: string | null;
  chainHead: number | null;
  blocksBehind: number | null;
  resyncFromBlock: number | null;
}
