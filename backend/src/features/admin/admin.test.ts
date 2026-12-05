jest.mock('@/config/env', () => ({
  env: {
    JWT_SECRET: 'test-jwt-secret-at-least-32-chars-long!!',
    THIRDWEB_SECRET_KEY: 'test-thirdweb-secret',
    PINATA_JWT: 'test-pinata-jwt',
    PINATA_GATEWAY: 'test.mypinata.cloud',
    CONTRACT_DEPLOYMENT_BLOCK: 1000,
  },
}));

jest.mock('@/shared/services/blockchain.service', () => ({
  blockchainService: { getBlockNumber: jest.fn() },
}));

import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import jwt from 'jsonwebtoken';
import { app } from '@/app';
import { env } from '@/config/env';
import { User } from '@/shared/models/user.model';
import { Transaction } from '@/shared/models/transaction.model';
import { SyncState } from '@/shared/models/syncState.model';
import { blockchainService } from '@/shared/services/blockchain.service';

const getBlockNumber = blockchainService.getBlockNumber as jest.Mock;

async function tokenFor(role: 'buyer' | 'organizer' | 'admin', n: number): Promise<string> {
  const wallet = `0x${String(n).repeat(40)}`;
  const user = await User.create({ walletAddress: wallet, email: `${role}${n}@x.io`, name: role, role });
  const userId = user._id.toString();
  return jwt.sign({ sub: userId, userId, walletAddress: wallet, role }, env.JWT_SECRET, { expiresIn: '1h' });
}

function tx(txHash: string, type: string, status: string, minutesAgo: number) {
  return {
    txHash,
    type,
    status,
    tokenId: '1',
    fromWallet: '0x0000000000000000000000000000000000000000',
    toWallet: '0x1111111111111111111111111111111111111111',
    timestamp: new Date(Date.now() - minutesAgo * 60_000),
  };
}

describe('Admin monitoring API (TASK-BE-14)', () => {
  let mongoServer: MongoMemoryServer;
  let adminToken: string;
  let organizerToken: string;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    adminToken = await tokenFor('admin', 1);
    organizerToken = await tokenFor('organizer', 2);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await Transaction.deleteMany({});
    await SyncState.deleteMany({});
    getBlockNumber.mockReset();
  });

  describe('auth', () => {
    it.each([
      ['get', '/api/admin/transactions'],
      ['get', '/api/admin/sync-status'],
      ['post', '/api/admin/sync/resync'],
    ])('%s %s: 401 without token, 403 for organizer', async (method, path) => {
      const agent = request(app) as any;
      expect((await agent[method](path)).status).toBe(401);
      const res = await (request(app) as any)[method](path).set('Authorization', `Bearer ${organizerToken}`);
      expect(res.status).toBe(403);
    });
  });

  describe('GET /api/admin/transactions', () => {
    beforeEach(async () => {
      await Transaction.create([
        tx('0xa', 'mint', 'SUCCESS', 30),
        tx('0xb', 'mint', 'PENDING_MINT', 20),
        tx('0xc', 'redeem', 'FAILED', 10),
        tx('0xd', 'resell', 'SUCCESS', 5),
      ]);
    });

    it('lists all transactions newest first with pagination', async () => {
      const res = await request(app)
        .get('/api/admin/transactions?limit=3')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.transactions.map((t: any) => t.txHash)).toEqual(['0xd', '0xc', '0xb']);
      expect(res.body.data.pagination).toEqual({ page: 1, limit: 3, total: 4, totalPages: 2 });
    });

    it('filters by type and status', async () => {
      const res = await request(app)
        .get('/api/admin/transactions?type=mint&status=PENDING_MINT')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.body.data.transactions.map((t: any) => t.txHash)).toEqual(['0xb']);
    });

    it('rejects an unknown status with 400', async () => {
      const res = await request(app)
        .get('/api/admin/transactions?status=BROKEN')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(400);
    });
  });

  describe('GET /api/admin/sync-status', () => {
    it('reports the checkpoint against the chain head', async () => {
      await SyncState.create({ lastProcessedBlock: 1500, resyncFromBlock: 1200 });
      getBlockNumber.mockResolvedValue(1510);
      const res = await request(app)
        .get('/api/admin/sync-status')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        lastProcessedBlock: 1500,
        chainHead: 1510,
        blocksBehind: 10,
        resyncFromBlock: 1200,
      });
      expect(res.body.data.lastSyncedAt).toEqual(expect.any(String));
    });

    it('still answers when the RPC is down or nothing has synced yet', async () => {
      getBlockNumber.mockRejectedValue(new Error('rpc down'));
      const res = await request(app)
        .get('/api/admin/sync-status')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        lastProcessedBlock: null,
        lastSyncedAt: null,
        chainHead: null,
        blocksBehind: null,
        resyncFromBlock: null,
      });
    });
  });

  describe('POST /api/admin/sync/resync', () => {
    it('stores the request and returns 202', async () => {
      const res = await request(app)
        .post('/api/admin/sync/resync')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ fromBlock: 1200 });
      expect(res.status).toBe(202);
      expect(res.body.data).toEqual({ resyncFromBlock: 1200 });
      expect((await SyncState.findOne({}))?.resyncFromBlock).toBe(1200);
    });

    it('does not refresh the listener liveness timestamp', async () => {
      const synced = await SyncState.create({ lastProcessedBlock: 1500 });
      await request(app)
        .post('/api/admin/sync/resync')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ fromBlock: 1200 });
      const after = await SyncState.findOne({});
      expect(after?.resyncFromBlock).toBe(1200);
      expect(after?.updatedAt.getTime()).toBe(synced.updatedAt.getTime());
    });

    it('clamps a block below the deployment block', async () => {
      const res = await request(app)
        .post('/api/admin/sync/resync')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ fromBlock: 0 });
      expect(res.body.data).toEqual({ resyncFromBlock: 1000 });
    });

    it.each([[-1], [1.5], ['abc'], [undefined]])('rejects fromBlock=%p with 400', async (fromBlock) => {
      const res = await request(app)
        .post('/api/admin/sync/resync')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ fromBlock });
      expect(res.status).toBe(400);
    });
  });
});
