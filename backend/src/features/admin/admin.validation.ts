import { z } from 'zod';

export const adminTransactionsQuerySchema = z.object({
  type: z.enum(['mint', 'transfer', 'resell', 'redeem']).optional(),
  status: z.enum(['SUCCESS', 'PENDING_MINT', 'FAILED']).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
});

export const resyncBodySchema = z.object({
  fromBlock: z.number().int().min(0),
});

export type AdminTransactionsQuery = z.infer<typeof adminTransactionsQuerySchema>;
