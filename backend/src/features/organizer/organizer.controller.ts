import { Request, Response, NextFunction } from 'express';
import { sendSuccess, sendError } from '@/shared/utils/response';
import { getOrganizerAnalyticsService } from './organizer.service';

export async function getOrganizerAnalyticsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      sendError(res, 'Unauthorized', 401);
      return;
    }

    sendSuccess(res, await getOrganizerAnalyticsService(userId));
  } catch (error) {
    next(error);
  }
}
