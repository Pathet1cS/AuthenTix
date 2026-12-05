import { Router } from 'express';
import {
  getAdminTransactionsController,
  getSyncStatusController,
  requestResyncController,
} from './admin.controller';
import { authenticateJWT } from '@/shared/middleware/authenticateJWT';
import { authorizeRole } from '@/shared/middleware/authorizeRole';

// Admin monitoring (TASK-BE-14)
export const adminRouter = Router();

adminRouter.use(authenticateJWT, authorizeRole('admin'));

adminRouter.get('/transactions', getAdminTransactionsController);
adminRouter.get('/sync-status', getSyncStatusController);
adminRouter.post('/sync/resync', requestResyncController);
