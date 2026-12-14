import mongoose, { Document, FilterQuery, Types } from 'mongoose';
import { ethers } from 'ethers';
import { Event, IEvent } from '@/shared/models/event.model';
import { User } from '@/shared/models/user.model';
import { UploadFile, uploadJsonToIpfs } from '@/shared/utils/ipfs';
import { buildEventMetadata, uploadEventAssets } from './event.metadata';
import { createError } from '@/shared/utils/appError';
import { getNextSequence } from '@/shared/models/counter.model';
import { blockchainService } from '@/shared/services/blockchain.service';
import { isTxOutcomeUnknown } from '@/shared/services/txOutcome';
import { ethToWei } from '@/shared/utils/eth';

export interface CreateEventServiceParams {
  organizerId: string;
  name: string;
  description: string;
  location: string;
  eventDate: Date;
  saleDeadline: Date;
  ticketPrice: number;
  maxResalePrice: number;
  totalCapacity: number;
  posterCID?: string;
  posterFile?: UploadFile;
}

export async function createEventService(params: CreateEventServiceParams): Promise<IEvent> {
  let posterCID = params.posterCID;
  let metadataCID: string;

  if (params.posterFile) {
    const assets = await uploadEventAssets(params.posterFile, {
      name: params.name,
      description: params.description,
      location: params.location,
      eventDate: params.eventDate,
      saleDeadline: params.saleDeadline,
      ticketPrice: params.ticketPrice,
      maxResalePrice: params.maxResalePrice,
      totalCapacity: params.totalCapacity,
    });
    posterCID = assets.posterCID;
    metadataCID = assets.metadataCID;
  } else if (posterCID) {
    const metadata = buildEventMetadata({
      name: params.name,
      description: params.description,
      location: params.location,
      posterCID,
      eventDate: params.eventDate,
      saleDeadline: params.saleDeadline,
      ticketPrice: params.ticketPrice,
      maxResalePrice: params.maxResalePrice,
      totalCapacity: params.totalCapacity,
    });
    metadataCID = await uploadJsonToIpfs(metadata, 'metadata.json');
  } else {
    throw createError('Either poster file or posterCID must be provided', 400);
  }

  const newEvent = await Event.create({
    organizerId: new mongoose.Types.ObjectId(params.organizerId),
    name: params.name,
    description: params.description,
    location: params.location,
    eventDate: params.eventDate,
    ticketPrice: params.ticketPrice,
    maxResalePrice: params.maxResalePrice,
    saleDeadline: params.saleDeadline,
    totalCapacity: params.totalCapacity,
    remainingQuota: params.totalCapacity,
    posterCID,
    metadataCID,
    status: 'draft',
  });

  const onChainEventId = await getNextSequence('onChainEventId');
  const maxResalePriceInWei = ethToWei(params.maxResalePrice);
  const saleDeadlineTimestamp = Math.floor(new Date(params.saleDeadline).getTime() / 1000);

  // If registration fails the event stays `draft`. The relayer already retries the
  // broadcast of one signed transaction; retrying the whole call here would re-send
  // createEvent and revert with "Event ID already exists" (AUDIT-05).
  let onChainTxHash: string;
  try {
    ({ txHash: onChainTxHash } = await blockchainService.registerEventOnChain({
      onChainEventId,
      maxResalePrice: maxResalePriceInWei,
      saleDeadline: saleDeadlineTimestamp,
      totalCapacity: params.totalCapacity,
    }));
  } catch (error) {
    if (isTxOutcomeUnknown(error)) {
      // Keep the id and hash on the draft so an admin can activate it once the tx is mined.
      newEvent.onChainEventId = onChainEventId;
      newEvent.onChainTxHash = error.txHash;
      await newEvent.save().catch(() => undefined);
      console.error('[ADMIN_ALERT_EVENT_REGISTRATION_UNCONFIRMED]', {
        eventId: newEvent._id.toString(),
        onChainEventId,
        txHash: error.txHash,
      });
    }
    throw error;
  }

  newEvent.status = 'active';
  newEvent.onChainEventId = onChainEventId;
  newEvent.onChainTxHash = onChainTxHash;
  await newEvent.save();

  return newEvent;
}

export interface GetEventsServiceQuery {
  page?: number;
  limit?: number;
  status?: 'active' | 'soldout' | 'ended' | 'all';
  search?: string;
}

export interface PaginatedEventsResult {
  events: IEvent[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export async function getEventsService(query: GetEventsServiceQuery): Promise<PaginatedEventsResult> {
  const filter: FilterQuery<IEvent> = {};

  const status = query.status ?? 'active';
  if (status !== 'all') {
    filter.status = status;
  }

  if (query.search) {
    const escaped = query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    filter.$or = [{ name: regex }, { description: regex }, { location: regex }];
  }

  const page = query.page ?? 1;
  const limit = query.limit ?? 10;
  const skip = (page - 1) * limit;

  const [events, total] = await Promise.all([
    Event.find(filter).sort({ eventDate: 1 }).skip(skip).limit(limit).exec(),
    Event.countDocuments(filter),
  ]);

  return {
    events,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
}

export type EventDetail = Omit<IEvent, keyof Document> & {
  _id: Types.ObjectId;
  payeeWallet: string | null;
};

export async function getEventByIdService(id: string): Promise<EventDetail | null> {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw createError('Invalid event ID format', 400);
  }

  const event = await Event.findById(id).lean<Omit<EventDetail, 'payeeWallet'>>();
  if (!event) return null;

  // Buyers pay this address before purchase; must match the wallet the purchase service verifies against.
  const organizer = await User.findById(event.organizerId).select('walletAddress').lean();
  return { ...event, payeeWallet: organizer?.walletAddress.toLowerCase() ?? null };
}
