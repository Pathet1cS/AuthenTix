import { Request, Response, NextFunction } from 'express';
import {
  getAdminTransactionsService,
  getSyncStatusService,
  requestResyncService,
} from './admin.service';
import { adminTransactionsQuerySchema, resyncBodySchema } from './admin.validation';
import { sendSuccess } from '@/shared/utils/response';
import { createError } from '@/shared/utils/appError';

export async function getAdminTransactionsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const parsed = adminTransactionsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw createError(parsed.error.errors[0]?.message || 'Invalid query parameters', 400);
    }
    sendSuccess(res, await getAdminTransactionsService(parsed.data));
  } catch (error) {
    next(error);
  }
}

export async function getSyncStatusController(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    sendSuccess(res, await getSyncStatusService());
  } catch (error) {
    next(error);
  }
}

export async function requestResyncController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const parsed = resyncBodySchema.safeParse(req.body);
    if (!parsed.success) {
      throw createError(parsed.error.errors[0]?.message || 'Invalid request body', 400);
    }
    // 202: the listener process executes the replay asynchronously.
    sendSuccess(res, await requestResyncService(parsed.data.fromBlock), 202);
  } catch (error) {
    next(error);
  }
}
