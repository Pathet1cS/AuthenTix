import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import {
  purchaseTicketService,
  getPurchaseEligibilityService,
  getMyTicketsService,
  createResaleListingService,
  cancelResaleListingService,
  fulfillResalePurchaseService,
  getResaleMarketplaceService,
  verifyTicketService,
  getTicketHistoryService,
} from './tickets.service';
import {
  createResaleListingSchema,
  cancelResaleListingSchema,
  fulfillResalePurchaseSchema,
  myTicketsQuerySchema,
  resaleMarketplaceQuerySchema,
  verifyTicketSchema,
  ticketHistoryParamsSchema,
} from './tickets.validation';
import { sendSuccess } from '@/shared/utils/response';
import { createError } from '@/shared/utils/appError';

const purchaseSchema = z.object({
  eventId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid event ID format'),
  paymentTxHash: z
    .string()
    .regex(/^0x[a-fA-F0-9]{64}$/, 'Invalid payment transaction hash')
    .optional(),
});

export async function purchaseTicketController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const parsed = purchaseSchema.safeParse(req.body);
    if (!parsed.success) {
      throw createError(parsed.error.errors[0]?.message || 'Invalid request body', 400);
    }

    if (!req.user || !req.user.walletAddress) {
      throw createError('Authenticated buyer wallet required', 401);
    }

    const result = await purchaseTicketService(
      req.user.walletAddress,
      parsed.data.eventId,
      parsed.data.paymentTxHash,
    );

    sendSuccess(res, result, 201);
  } catch (error) {
    next(error);
  }
}

const eligibilityParamsSchema = z.object({
  eventId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid event ID format'),
});

export async function getPurchaseEligibilityController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const parsed = eligibilityParamsSchema.safeParse(req.params);
    if (!parsed.success) {
      throw createError(parsed.error.errors[0]?.message || 'Invalid event ID', 400);
    }

    if (!req.user || !req.user.walletAddress) {
      throw createError('Authenticated buyer wallet required', 401);
    }

    const result = await getPurchaseEligibilityService(req.user.walletAddress, parsed.data.eventId);
    sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
}

export async function getMyTicketsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user || !req.user.walletAddress) {
      throw createError('Authenticated buyer wallet required', 401);
    }

    const parsed = myTicketsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw createError(parsed.error.errors[0]?.message || 'Invalid query parameters', 400);
    }

    const result = await getMyTicketsService(req.user.walletAddress, parsed.data);
    sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
}

export async function createResaleListingController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user || !req.user.walletAddress) {
      throw createError('Authenticated seller wallet required', 401);
    }

    const parsed = createResaleListingSchema.safeParse(req.body);
    if (!parsed.success) {
      throw createError(parsed.error.errors[0]?.message || 'Invalid request body', 400);
    }

    const result = await createResaleListingService(req.user.walletAddress, parsed.data);
    sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
}

export async function cancelResaleListingController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user || !req.user.walletAddress) {
      throw createError('Authenticated seller wallet required', 401);
    }

    const tokenId = req.params.tokenId;
    if (!tokenId) {
      throw createError('Token ID is required', 400);
    }

    const parsed = cancelResaleListingSchema.safeParse(req.body);
    if (!parsed.success) {
      throw createError(parsed.error.errors[0]?.message || 'Invalid request body', 400);
    }

    const result = await cancelResaleListingService(
      req.user.walletAddress,
      tokenId,
      parsed.data.txHash,
    );
    sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
}

export async function fulfillResalePurchaseController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user || !req.user.walletAddress) {
      throw createError('Authenticated buyer wallet required', 401);
    }

    const parsed = fulfillResalePurchaseSchema.safeParse(req.body);
    if (!parsed.success) {
      throw createError(parsed.error.errors[0]?.message || 'Invalid request body', 400);
    }

    const result = await fulfillResalePurchaseService(req.user.walletAddress, parsed.data);
    sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
}

export async function verifyTicketController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const parsed = verifyTicketSchema.safeParse(req.body);
    if (!parsed.success) {
      throw createError(parsed.error.errors[0]?.message || 'Invalid request body', 400);
    }

    if (!req.user) {
      throw createError('Missing authentication token', 401);
    }

    const result = await verifyTicketService(parsed.data, req.user);
    sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
}

export async function getResaleMarketplaceController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const parsed = resaleMarketplaceQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw createError(parsed.error.errors[0]?.message || 'Invalid query parameters', 400);
    }

    const result = await getResaleMarketplaceService(parsed.data);
    sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
}

export async function getTicketHistoryController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const parsed = ticketHistoryParamsSchema.safeParse(req.params);
    if (!parsed.success) {
      throw createError(parsed.error.errors[0]?.message || 'Invalid token ID', 400);
    }

    const result = await getTicketHistoryService(parsed.data.tokenId);
    sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
}
