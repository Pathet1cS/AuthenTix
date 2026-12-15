import { Event } from '@/shared/models/event.model';
import { Ticket } from '@/shared/models/ticket.model';
import { Transaction } from '@/shared/models/transaction.model';
import { User } from '@/shared/models/user.model';
import { blockchainService } from '@/shared/services/blockchain.service';
import { isTxOutcomeUnknown } from '@/shared/services/txOutcome';
import { consumeNonce } from '@/shared/services/nonce.service';
import { verifyWalletSignature } from '@/shared/utils/signature';
import { createError } from '@/shared/utils/appError';
import { isDuplicateKeyError } from '@/shared/utils/mongoErrors';
import { toIpfsUri } from '@/shared/utils/ipfsUri';
import { ethToWei } from '@/shared/utils/eth';
import { VerifyTicketPayload, serializeQrPayload } from './tickets.validation';
import { ethers } from 'ethers';

export interface PurchaseTicketResult {
  tokenId: string;
  txHash: string;
}

/**
 * Most tickets one wallet may hold for one event (AUDIT-01). For paid events the
 * buyer has already paid by the time this runs, so a rejection keeps the claim row
 * PENDING_MINT and raises the paid-not-minted alert for a refund; the frontend
 * should check the limit before asking for payment.
 * shortcut: a count, not a lock, so parallel requests from one wallet can pass
 * it together; paid events still cost one payment per ticket.
 */
export const MAX_TICKETS_PER_WALLET = 4;

/**
 * Tickets the wallet holds for the event, plus mints that were sent but not yet
 * confirmed (a real hash, no Ticket row yet). Shared by the purchase limit check
 * and the pre-payment eligibility check so the two can never disagree.
 */
async function countHeldTickets(eventId: unknown, normalizedWallet: string): Promise<number> {
  return (
    (await Ticket.countDocuments({ eventId, ownerWallet: normalizedWallet })) +
    (await Transaction.countDocuments({
      eventId,
      toWallet: normalizedWallet,
      type: 'mint',
      status: 'PENDING_MINT',
      txHash: /^0x/,
    }))
  );
}

export interface PurchaseEligibility {
  eventId: string;
  held: number;
  maxPerWallet: number;
  canPurchase: boolean;
  /** Why the purchase would be rejected; null when `canPurchase` is true. */
  reason: string | null;
  ticketPrice: number;
  /** Address the buyer pays before calling purchase; null for free events. */
  payeeWallet: string | null;
}

/**
 * The checks `purchaseTicketService` runs after payment, run before it, so the
 * frontend never asks a buyer to pay for a ticket that would be refused. Advisory
 * only: the purchase call re-checks everything.
 */
export async function getPurchaseEligibilityService(
  buyerWallet: string,
  eventId: string,
): Promise<PurchaseEligibility> {
  const normalizedWallet = buyerWallet.trim().toLowerCase();
  const event = await Event.findById(eventId);
  if (!event) {
    throw createError('Event not found', 404);
  }

  const held = await countHeldTickets(event._id, normalizedWallet);

  let payeeWallet: string | null = null;
  if (event.ticketPrice > 0) {
    const organizer = await User.findById(event.organizerId).select('walletAddress').lean();
    payeeWallet = organizer?.walletAddress.toLowerCase() ?? null;
  }

  let reason: string | null = null;
  if (held >= MAX_TICKETS_PER_WALLET) {
    reason = `Ticket limit reached: at most ${MAX_TICKETS_PER_WALLET} tickets per wallet for this event`;
  } else if (event.status === 'soldout' || event.remainingQuota <= 0) {
    reason = 'Event is sold out';
  } else if (event.status !== 'active') {
    reason = 'Event is not active for ticket purchase';
  } else if (new Date() > new Date(event.saleDeadline)) {
    reason = 'Ticket sale deadline has passed';
  } else if (event.onChainEventId === undefined || event.onChainEventId === null) {
    reason = 'Event is not yet registered on-chain';
  } else if (event.ticketPrice > 0 && !payeeWallet) {
    reason = 'Event organizer wallet not found';
  }

  return {
    eventId: event._id.toString(),
    held,
    maxPerWallet: MAX_TICKETS_PER_WALLET,
    canPurchase: reason === null,
    reason,
    ticketPrice: event.ticketPrice,
    payeeWallet,
  };
}

export async function purchaseTicketService(
  buyerWallet: string,
  eventId: string,
  paymentTxHash?: string,
): Promise<PurchaseTicketResult> {
  const normalizedWallet = buyerWallet.trim().toLowerCase();

  const event = await Event.findById(eventId);
  if (!event) {
    throw createError('Event not found', 404);
  }

  // Set only for paid events; free events skip payment and the claim row.
  let paymentHash: string | undefined;
  if (event.ticketPrice > 0) {
    if (!paymentTxHash) {
      throw createError('Payment transaction hash is required for paid events', 400);
    }
    paymentHash = paymentTxHash.trim().toLowerCase();

    const organizer = await User.findById(event.organizerId);
    if (!organizer) {
      throw createError('Event organizer wallet not found', 500);
    }

    await blockchainService.verifyPaymentOnChain({
      txHash: paymentHash,
      fromWallet: normalizedWallet,
      toWallet: organizer.walletAddress.toLowerCase(),
      minValueWei: ethToWei(event.ticketPrice),
    });

    // Claim the payment before touching quota or the relayer, so one payment
    // can never buy two tickets even under concurrent requests.
    try {
      await Transaction.create({
        txHash: `pending_mint_${paymentHash}`,
        type: 'mint',
        tokenId: '0',
        fromWallet: ethers.ZeroAddress,
        toWallet: normalizedWallet,
        price: event.ticketPrice,
        timestamp: new Date(),
        status: 'PENDING_MINT',
        paymentTxHash: paymentHash,
        eventId: event._id,
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw createError('Payment transaction already used', 409);
      }
      throw error;
    }
  }

  // The claim row stays PENDING_MINT; this alert is what lets an admin refund or re-mint.
  const alertPaidNotMinted = (reason: unknown) =>
    console.error('[ADMIN_ALERT_PAID_NOT_MINTED] Buyer paid but no ticket was minted:', {
      buyerWallet: normalizedWallet,
      eventId: event._id.toString(),
      paymentTxHash: paymentHash,
      reason: reason instanceof Error ? reason.message : reason,
      timestamp: new Date().toISOString(),
    });

  try {
    // Unconfirmed mints (sent, real hash, no Ticket yet) count too, so retrying after
    // a "not yet confirmed" error cannot mint past the limit.
    const held = await countHeldTickets(event._id, normalizedWallet);
    if (held >= MAX_TICKETS_PER_WALLET) {
      throw createError(
        `Ticket limit reached: at most ${MAX_TICKETS_PER_WALLET} tickets per wallet for this event`,
        400,
      );
    }

    if (event.status === 'soldout' || event.remainingQuota <= 0) {
      throw createError('Event is sold out', 400);
    }

    if (event.status !== 'active') {
      throw createError('Event is not active for ticket purchase', 400);
    }

    if (new Date() > new Date(event.saleDeadline)) {
      throw createError('Ticket sale deadline has passed', 400);
    }

    if (event.onChainEventId === undefined || event.onChainEventId === null) {
      throw createError('Event is not yet registered on-chain', 500);
    }

    // Atomically decrement quota
    const updatedEvent = await Event.findOneAndUpdate(
      { _id: event._id, remainingQuota: { $gt: 0 } },
      { $inc: { remainingQuota: -1 } },
      { new: true },
    );

    if (!updatedEvent) {
      throw createError('Event is sold out', 400);
    }

    // If quota reaches 0, mark as soldout
    if (updatedEvent.remainingQuota === 0) {
      await Event.findByIdAndUpdate(event._id, { status: 'soldout' });
    }
  } catch (error) {
    if (paymentHash) alertPaidNotMinted(error);
    throw error;
  }

  // Wallets and explorers need an ipfs:// URI; a bare CID cannot be fixed after mint (AUDIT-07).
  const tokenURI = toIpfsUri(event.metadataCID);

  // The relayer retries only the broadcast of one signed transaction, never the whole
  // mint, so a lost receipt cannot mint twice (AUDIT-05). `minted` lets the catch tell
  // "never minted" from "minted, DB write failed".
  let minted: { tokenId: string; txHash: string } | undefined;
  try {
    const mintResult = await blockchainService.mintTicketOnChain({
      buyerWallet: normalizedWallet,
      onChainEventId: event.onChainEventId!,
      metadataURI: tokenURI,
    });
    minted = mintResult;

    // Success persistence
    try {
      await Ticket.create({
        tokenId: mintResult.tokenId,
        eventId: event._id,
        ownerWallet: normalizedWallet,
        tokenURI,
        mintTxHash: mintResult.txHash,
        lastTransferTxHash: '',
        blockNumber: mintResult.blockNumber,
        isUsed: false,
        usedAt: null,
      });
    } catch (error) {
      // The event listener already indexed this ticket from the same mint.
      if (!isDuplicateKeyError(error)) throw error;
    }

    if (paymentHash) {
      const settleClaim = () =>
        Transaction.updateOne(
          { paymentTxHash: paymentHash },
          { txHash: mintResult.txHash, tokenId: mintResult.tokenId, status: 'SUCCESS' },
        );
      try {
        await settleClaim();
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
        // The event listener already indexed this mint. Drop its row, not the claim,
        // so the payment link survives a crash between the two writes.
        await Transaction.deleteOne({
          txHash: mintResult.txHash,
          paymentTxHash: { $exists: false },
        });
        await settleClaim();
      }
    } else {
      try {
        await Transaction.create({
          txHash: mintResult.txHash,
          type: 'mint',
          tokenId: mintResult.tokenId,
          fromWallet: ethers.ZeroAddress,
          toWallet: normalizedWallet,
          price: event.ticketPrice,
          timestamp: new Date(),
          status: 'SUCCESS',
        });
      } catch (error) {
        // The event listener already indexed this mint.
        if (!isDuplicateKeyError(error)) throw error;
      }
    }

    return {
      tokenId: mintResult.tokenId,
      txHash: mintResult.txHash,
    };
  } catch (error: any) {
    if (isTxOutcomeUnknown(error)) {
      // The mint was broadcast but not confirmed: it may still land, so never re-mint.
      // Recording the real hash lets the listener settle the row when the mint is indexed.
      console.error('[ADMIN_ALERT_MINT_UNCONFIRMED] Mint sent but not confirmed; do not re-mint:', {
        buyerWallet: normalizedWallet,
        eventId: event._id.toString(),
        paymentTxHash: paymentHash,
        mintTxHash: error.txHash,
        timestamp: new Date().toISOString(),
      });
      await recordUnconfirmedMint(error.txHash, paymentHash, {
        txHash: error.txHash,
        type: 'mint',
        tokenId: '0',
        fromWallet: ethers.ZeroAddress,
        toWallet: normalizedWallet,
        price: event.ticketPrice,
        timestamp: new Date(),
        status: 'PENDING_MINT',
        eventId: event._id,
      }).catch((dbError) =>
        console.error('[ADMIN_ALERT_MINT_UNCONFIRMED] Could not record the pending mint:', dbError),
      );
      // Hand the seat back: the listener decrements quota when (if) it indexes this
      // mint, so the count is right whether the transaction lands or is dropped.
      await releaseSeat(event._id).catch((dbError) =>
        console.error('[ADMIN_ALERT_MINT_UNCONFIRMED] Could not release the seat:', dbError),
      );
      throw createError(
        'Mint transaction sent but not yet confirmed. Queued as PENDING_MINT for recovery.',
        500,
      );
    }
    if (paymentHash && minted) {
      // Ticket is on-chain; only the DB settle failed. Must not be refunded or re-minted.
      console.error('[ADMIN_ALERT_PAID_MINTED_UNSETTLED] Ticket minted but payment claim not settled:', {
        buyerWallet: normalizedWallet,
        eventId: event._id.toString(),
        paymentTxHash: paymentHash,
        mintTxHash: minted.txHash,
        tokenId: minted.tokenId,
        reason: error?.message || error,
        timestamp: new Date().toISOString(),
      });
      // Best effort: link the claim row (still PENDING_MINT) to the minted token.
      await Transaction.updateOne({ paymentTxHash: paymentHash }, { tokenId: minted.tokenId }).catch(
        () => undefined,
      );
      throw createError(
        'Minting failed after retries. Transaction queued as PENDING_MINT for recovery.',
        500,
      );
    }
    if (paymentHash) {
      // The claim row already records this purchase as PENDING_MINT.
      alertPaidNotMinted(error);
      await releaseSeat(event._id).catch((dbError) =>
        console.error('[ADMIN_ALERT_PAID_NOT_MINTED] Could not release the seat:', dbError),
      );
      throw createError(
        'Minting failed after retries. Transaction queued as PENDING_MINT for recovery.',
        500,
      );
    }

    if (!minted) {
      await releaseSeat(event._id).catch((dbError) =>
        console.error('[ADMIN_ALERT_MINT_FAILED] Could not release the seat:', dbError),
      );
    }

    // PRD Section 13 Failure Recovery
    const placeholderTxHash = `pending_mint_${new Date().getTime()}_${Math.random().toString(36).substring(2, 9)}`;

    console.error('[ADMIN_ALERT_MINT_FAILED] Relayer failed to mint ticket after 3 retries:', {
      buyerWallet: normalizedWallet,
      eventId: event._id.toString(),
      onChainEventId: event.onChainEventId,
      error: error?.message || error,
      timestamp: new Date().toISOString(),
      placeholderTxHash,
    });

    await Transaction.create({
      txHash: placeholderTxHash,
      type: 'mint',
      tokenId: '0',
      fromWallet: ethers.ZeroAddress,
      toWallet: normalizedWallet,
      price: event.ticketPrice,
      timestamp: new Date(),
      status: 'PENDING_MINT',
    });

    throw createError(
      'Minting failed after retries. Transaction queued as PENDING_MINT for recovery.',
      500,
    );
  }
}

async function releaseSeat(eventId: unknown): Promise<void> {
  const restored = await Event.findOneAndUpdate(
    { _id: eventId },
    { $inc: { remainingQuota: 1 } },
    { new: true },
  );
  if (restored?.status === 'soldout' && restored.remainingQuota > 0) {
    await Event.updateOne({ _id: eventId, status: 'soldout' }, { status: 'active' });
  }
}

/**
 * Records a mint that was sent but not confirmed under its real hash, so the
 * listener settles the row when it indexes the mint.
 */
async function recordUnconfirmedMint(
  mintTxHash: string,
  paymentHash: string | undefined,
  freeRow: Record<string, unknown>,
): Promise<void> {
  try {
    if (paymentHash) {
      await Transaction.updateOne({ paymentTxHash: paymentHash }, { txHash: mintTxHash });
    } else {
      await Transaction.create(freeRow);
    }
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
    // The listener indexed the mint first, so it did land. For a paid purchase,
    // move the payment link onto that mint and settle it, so it is never refunded.
    if (!paymentHash) return;
    const indexed = await Transaction.findOneAndDelete({
      txHash: mintTxHash,
      paymentTxHash: { $exists: false },
    });
    await Transaction.updateOne(
      { paymentTxHash: paymentHash },
      { txHash: mintTxHash, tokenId: indexed?.tokenId ?? '0', status: indexed ? 'SUCCESS' : 'PENDING_MINT' },
    );
  }
}

export interface GetMyTicketsQuery {
  status?: string;
  page?: number;
  limit?: number;
}

export async function getMyTicketsService(
  walletAddress: string,
  query: GetMyTicketsQuery,
) {
  const normalizedWallet = walletAddress.trim().toLowerCase();
  const filter: any = { ownerWallet: normalizedWallet };

  if (query.status === 'active') {
    filter.isUsed = false;
    filter.isListed = false;
  } else if (query.status === 'resale') {
    filter.isListed = true;
  } else if (query.status === 'used') {
    filter.isUsed = true;
  }

  const page = query.page && query.page > 0 ? query.page : 1;
  const limit = query.limit && query.limit > 0 ? query.limit : 10;
  const skip = (page - 1) * limit;

  const total = await Ticket.countDocuments(filter);
  const tickets = await Ticket.find(filter)
    .populate('eventId')
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit);

  return {
    tickets,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
}

export interface CreateResaleListingData {
  tokenId: string;
  price: number;
  txHash: string;
}

export async function createResaleListingService(
  sellerWallet: string,
  data: CreateResaleListingData,
) {
  const normalizedSeller = sellerWallet.trim().toLowerCase();

  const ticket = await Ticket.findOne({ tokenId: data.tokenId });
  if (!ticket) {
    throw createError('Ticket not found', 404);
  }

  if (ticket.ownerWallet !== normalizedSeller) {
    throw createError('You do not own this ticket', 403);
  }

  if (ticket.isUsed) {
    throw createError('Cannot list an already redeemed ticket', 400);
  }

  if (ticket.isListed) {
    throw createError('Ticket is already listed for resale', 409);
  }

  const event = await Event.findById(ticket.eventId);
  if (!event) {
    throw createError('Event not found', 404);
  }

  if (data.price > event.maxResalePrice) {
    throw createError(
      `Resale price exceeds maximum allowed cap of ${event.maxResalePrice} ETH`,
      400,
    );
  }

  if (new Date() > new Date(event.saleDeadline)) {
    throw createError('Event sale deadline has passed', 400);
  }

  const expectedPriceWei = ethToWei(data.price);
  await blockchainService.verifyListingCreatedOnChain({
    txHash: data.txHash,
    tokenId: data.tokenId,
    sellerWallet: normalizedSeller,
    expectedPriceWei,
  });

  // Claim the tx hash before touching the ticket, so a replayed hash is a 409
  // and never changes ownership or listing state (AUDIT-04).
  await claimTxHash({
    txHash: data.txHash,
    type: 'resell',
    tokenId: data.tokenId,
    fromWallet: normalizedSeller,
    toWallet: ethers.ZeroAddress,
    price: data.price,
    timestamp: new Date(),
    status: 'SUCCESS',
  });

  const updatedTicket = await Ticket.findOneAndUpdate(
    { tokenId: data.tokenId, ownerWallet: normalizedSeller, isListed: false, isUsed: false },
    { isListed: true, resalePrice: data.price, listingTxHash: data.txHash },
    { new: true },
  );

  if (!updatedTicket) {
    await Transaction.deleteOne({ txHash: data.txHash });
    throw createError('Ticket cannot be listed: it is already listed, used or no longer yours', 409);
  }

  return updatedTicket;
}

export async function cancelResaleListingService(
  sellerWallet: string,
  tokenId: string,
  txHash: string,
) {
  const normalizedSeller = sellerWallet.trim().toLowerCase();

  const ticket = await Ticket.findOne({ tokenId });
  if (!ticket) {
    throw createError('Ticket not found', 404);
  }

  if (ticket.ownerWallet !== normalizedSeller) {
    throw createError('You do not own this ticket', 403);
  }

  if (!ticket.isListed) {
    throw createError('Ticket is not currently listed for resale', 400);
  }

  await blockchainService.verifyListingCancelledOnChain({
    txHash,
    tokenId,
    sellerWallet: normalizedSeller,
  });

  const updatedTicket = await Ticket.findOneAndUpdate(
    { tokenId, ownerWallet: normalizedSeller, isListed: true },
    { isListed: false, resalePrice: null, listingTxHash: '' },
    { new: true },
  );

  if (!updatedTicket) {
    throw createError('Ticket is not currently listed for resale', 400);
  }

  return updatedTicket;
}

async function claimTxHash(row: Record<string, unknown>): Promise<void> {
  try {
    await Transaction.create(row);
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw createError('Transaction hash already used', 409);
    }
    throw error;
  }
}

export interface FulfillResalePurchaseData {
  tokenId: string;
  txHash: string;
}

export async function fulfillResalePurchaseService(
  buyerWallet: string,
  data: FulfillResalePurchaseData,
) {
  const normalizedBuyer = buyerWallet.trim().toLowerCase();

  const ticket = await Ticket.findOne({ tokenId: data.tokenId });
  if (!ticket) {
    throw createError('Ticket not found', 404);
  }

  if (!ticket.isListed) {
    throw createError('Ticket is not listed for resale', 400);
  }

  const verifyResult = await blockchainService.verifyListingSoldOnChain({
    txHash: data.txHash,
    tokenId: data.tokenId,
    buyerWallet: normalizedBuyer,
  });

  const priceEth = Number(ethers.formatEther(verifyResult.priceWei));

  // Claim first: replaying an older sale hash must not hand the ticket back (AUDIT-04).
  await claimTxHash({
    txHash: data.txHash,
    type: 'resell',
    tokenId: data.tokenId,
    fromWallet: verifyResult.sellerWallet,
    toWallet: normalizedBuyer,
    price: priceEth,
    timestamp: new Date(),
    status: 'SUCCESS',
  });

  // The on-chain seller must be the owner MongoDB has listed, so a sale of an
  // earlier listing cannot be applied to the current one.
  const updatedTicket = await Ticket.findOneAndUpdate(
    { tokenId: data.tokenId, isListed: true, ownerWallet: verifyResult.sellerWallet },
    {
      ownerWallet: normalizedBuyer,
      isListed: false,
      resalePrice: null,
      listingTxHash: '',
      lastTransferTxHash: data.txHash,
      blockNumber: verifyResult.blockNumber,
    },
    { new: true },
  );

  if (updatedTicket) return updatedTicket;

  // The listener may have applied this transfer itself in the meantime.
  const current = await Ticket.findOne({ tokenId: data.tokenId });
  if (current?.lastTransferTxHash === data.txHash) return current;

  // MongoDB disagrees with the verified sale (for example the listing call never
  // reached the API). The listener skips this transfer because the claim row now
  // exists, so settle it here from the chain: if the buyer owns the ticket on-chain
  // the sale is current, otherwise it is an old sale being replayed.
  let onChainOwner: string | null = null;
  try {
    onChainOwner = await blockchainService.ownerOfOnChain(data.tokenId);
  } catch {
    // Treat an RPC failure as "not proven": reject below.
  }
  if (onChainOwner === normalizedBuyer) {
    const synced = await Ticket.findOneAndUpdate(
      { tokenId: data.tokenId },
      {
        ownerWallet: normalizedBuyer,
        isListed: false,
        resalePrice: null,
        listingTxHash: '',
        lastTransferTxHash: data.txHash,
        blockNumber: verifyResult.blockNumber,
      },
      { new: true },
    );
    if (synced) return synced;
  }

  await Transaction.deleteOne({ txHash: data.txHash });
  throw createError('Ticket resale already fulfilled or inactive', 409);
}

export interface GetResaleMarketplaceQuery {
  eventId?: string;
  sortBy?: string;
  page?: number;
  limit?: number;
}

export async function getResaleMarketplaceService(
  query: GetResaleMarketplaceQuery,
) {
  const filter: any = { isListed: true };
  if (query.eventId) {
    filter.eventId = query.eventId;
  }

  const sortOption: any = {};
  if (query.sortBy === 'price_asc') {
    sortOption.resalePrice = 1;
  } else if (query.sortBy === 'price_desc') {
    sortOption.resalePrice = -1;
  } else {
    sortOption.updatedAt = -1;
  }

  const page = query.page && query.page > 0 ? query.page : 1;
  const limit = query.limit && query.limit > 0 ? query.limit : 20;
  const skip = (page - 1) * limit;

  const total = await Ticket.countDocuments(filter);
  const listings = await Ticket.find(filter)
    .populate('eventId')
    .sort(sortOption)
    .skip(skip)
    .limit(limit);

  return {
    listings,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
}

const QR_VALIDITY_MS = 30_000;
const QR_CLOCK_SKEW_MS = 5_000;

export interface VerifyTicketResult {
  tokenId: string;
  isUsed: true;
  usedAt: Date;
  txHash: string;
}

export interface VerifyScanner {
  userId: string;
  role: 'buyer' | 'organizer' | 'admin';
}

export async function verifyTicketService(
  payload: VerifyTicketPayload,
  scanner: VerifyScanner,
): Promise<VerifyTicketResult> {
  const normalizedWallet = payload.walletAddress.trim().toLowerCase();
  const nowMs = Date.now();
  const expiresAtMs = payload.expiresAt * 1000;

  if (expiresAtMs <= nowMs) {
    throw createError('QR code has expired', 401);
  }
  // The payload carries no issuedAt, so bounding how far ahead expiresAt may
  // legally be is the only way to enforce the 30-second freshness window.
  if (expiresAtMs > nowMs + QR_VALIDITY_MS + QR_CLOCK_SKEW_MS) {
    throw createError('Invalid QR code timestamp', 401);
  }

  await consumeNonce({
    scope: 'qr-verify',
    nonce: payload.nonce,
    walletAddress: normalizedWallet,
    expiresAt: new Date(expiresAtMs),
  });

  const isValidSignature = await verifyWalletSignature({
    address: payload.walletAddress,
    message: serializeQrPayload(payload),
    signature: payload.signature,
  });
  if (!isValidSignature) {
    throw createError('Invalid signature', 401);
  }

  const ticket = await Ticket.findOne({ tokenId: payload.tokenId });
  if (!ticket) {
    throw createError('Ticket not found', 404);
  }
  // The scanner is bound to one event; this applies to admins as well.
  if (ticket.eventId.toString() !== payload.eventId) {
    throw createError('This ticket is not valid for the selected event', 403);
  }
  if (scanner.role !== 'admin') {
    const event = await Event.findById(ticket.eventId).select('organizerId').lean();
    if (!event || event.organizerId.toString() !== scanner.userId) {
      throw createError('You do not have permission to verify tickets for this event', 403);
    }
  }
  if (ticket.isUsed) {
    throw createError('Ticket has already been used', 409);
  }

  // Claim the ticket in Mongo before spending gas, so two concurrent scans of
  // the same ticket can't both reach the relayer.
  const lockedTicket = await Ticket.findOneAndUpdate(
    { tokenId: payload.tokenId, isUsed: false },
    {
      isUsed: true,
      usedAt: new Date(),
      isListed: false,
      resalePrice: null,
      listingTxHash: '',
    },
    { new: true },
  );
  if (!lockedTicket) {
    throw createError('Ticket has already been used', 409);
  }

  const rollbackLock = () =>
    Ticket.findOneAndUpdate(
      { tokenId: payload.tokenId },
      {
        isUsed: false,
        usedAt: null,
        isListed: ticket.isListed,
        resalePrice: ticket.resalePrice,
        listingTxHash: ticket.listingTxHash,
      },
    );

  let onChainOwner: string;
  try {
    onChainOwner = await blockchainService.ownerOfOnChain(payload.tokenId);
  } catch (error) {
    await rollbackLock();
    throw error;
  }

  // The contract, not MongoDB, is authoritative for current ownership — a
  // resale the backend hasn't indexed yet must still verify correctly.
  if (onChainOwner !== normalizedWallet) {
    await rollbackLock();
    throw createError('On-chain owner does not match ticket holder', 403);
  }

  let markResult: { txHash: string; blockNumber: number; alreadyUsed: boolean };
  try {
    // The relayer retries the broadcast itself; retrying the whole call could
    // re-send markUsed while the first transaction is still pending.
    markResult = await blockchainService.markUsedOnChain(payload.tokenId);
  } catch (error: any) {
    if (isTxOutcomeUnknown(error)) {
      // The redemption was sent and may still land. Keep the ticket locked as used:
      // unlocking could admit the holder twice. The listener records the redemption
      // when it is indexed; if it never lands an admin must unlock the ticket.
      console.error('[ADMIN_ALERT_MARK_USED_UNCONFIRMED] Redemption sent but not confirmed:', {
        tokenId: payload.tokenId,
        walletAddress: normalizedWallet,
        txHash: error.txHash,
        timestamp: new Date().toISOString(),
      });
      throw createError('Redemption sent but not yet confirmed on-chain; ticket held as used', 502);
    }

    await rollbackLock();

    const placeholderTxHash = `pending_redeem_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

    console.error('[ADMIN_ALERT_MARK_USED_FAILED] Relayer failed to mark ticket used after retries:', {
      tokenId: payload.tokenId,
      walletAddress: normalizedWallet,
      error: error?.message || error,
      timestamp: new Date().toISOString(),
      placeholderTxHash,
    });

    await Transaction.create({
      txHash: placeholderTxHash,
      type: 'redeem',
      tokenId: payload.tokenId,
      fromWallet: normalizedWallet,
      toWallet: ethers.ZeroAddress,
      price: 0,
      timestamp: new Date(),
      status: 'FAILED',
    });

    throw createError('Failed to record redemption on-chain after retries', 502);
  }

  if (markResult.alreadyUsed) {
    // The relayer no longer re-sends markUsed, so this revert means the ticket was
    // redeemed before this scan. Keep it locked as used and refuse entry.
    throw createError('Ticket has already been used', 409);
  }

  try {
    await Transaction.create({
      txHash: markResult.txHash,
      type: 'redeem',
      tokenId: payload.tokenId,
      fromWallet: normalizedWallet,
      toWallet: ethers.ZeroAddress,
      price: 0,
      timestamp: new Date(),
      status: 'SUCCESS',
    });
  } catch (error) {
    // The listener already recorded this redemption.
    if (!isDuplicateKeyError(error)) throw error;
  }

  return {
    tokenId: payload.tokenId,
    isUsed: true,
    usedAt: lockedTicket.usedAt as Date,
    txHash: markResult.txHash,
  };
}

export interface TicketHistoryItem {
  txHash: string;
  type: 'mint' | 'transfer' | 'resell' | 'redeem';
  fromWallet: string;
  toWallet: string;
  price: number;
  timestamp: Date;
}

export interface TicketHistoryResult {
  tokenId: string;
  history: TicketHistoryItem[];
}

export async function getTicketHistoryService(
  tokenId: string,
): Promise<TicketHistoryResult> {
  const ticket = await Ticket.findOne({ tokenId }).select('tokenId').lean();
  if (!ticket) {
    throw createError('Ticket not found', 404);
  }

  const history = await Transaction.find({ tokenId, status: 'SUCCESS' })
    .select('txHash type fromWallet toWallet price timestamp -_id')
    .sort({ timestamp: 1, createdAt: 1 })
    .lean<TicketHistoryItem[]>();

  return { tokenId, history };
}

