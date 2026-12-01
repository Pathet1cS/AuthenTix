import { Router } from 'express';
import { authenticateJWT } from '@/shared/middleware/authenticateJWT';
import { authorizeRole } from '@/shared/middleware/authorizeRole';
import { getOrganizerAnalyticsController } from './organizer.controller';

export const organizerRouter = Router();

organizerRouter.get(
  '/analytics',
  authenticateJWT,
  authorizeRole('organizer', 'admin'),
  getOrganizerAnalyticsController,
);
