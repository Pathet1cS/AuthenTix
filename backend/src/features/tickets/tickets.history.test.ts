jest.mock('@/config/env', () => ({
  env: {
    JWT_SECRET: 'test-jwt-secret-at-least-32-chars-long!!',
    THIRDWEB_SECRET_KEY: 'test-thirdweb-secret',
    AUTH_DOMAIN: 'localhost:3000',
    PINATA_JWT: 'test-pinata-jwt',
    PINATA_GATEWAY: 'test.mypinata.cloud',
    CONTRACT_ADDRESS: '0x1111111111111111111111111111111111111111',
    RELAYER_PRIVATE_KEY: '0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    RPC_URL: 'http://127.0.0.1:8545',
  },
}));

import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { ethers } from 'ethers';
import { app } from '@/app';
import { Event } from '@/shared/models/event.model';
import { Ticket } from '@/shared/models/ticket.model';
import { Transaction } from '@/shared/models/transaction.model';

describe('GET /api/tickets/:tokenId/history Integration', () => {
  let mongoServer: MongoMemoryServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    await Event.init();
    await Ticket.init();
    await Transaction.init();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  afterEach(async () => {
    await Event.deleteMany({});
    await Ticket.deleteMany({});
    await Transaction.deleteMany({});
  });

  async function seedTicket(tokenId = '101') {
    const event = await Event.create({
      organizerId: new mongoose.Types.ObjectId(),
      name: 'Provenance Fest',
      description: 'Event for provenance history testing',
      location: 'Jakarta',
      eventDate: new Date(Date.now() + 86400000),
      ticketPrice: 0.05,
      maxResalePrice: 0.1,
      saleDeadline: new Date(Date.now() + 3600000),
      totalCapacity: 100,
      remainingQuota: 99,
      posterCID: 'QmPoster',
      metadataCID: 'ipfs://QmMeta',
      onChainEventId: 1,
      status: 'active',
    });

    return Ticket.create({
      tokenId,
      eventId: event._id,
      ownerWallet: '0x2222222222222222222222222222222222222222',
      tokenURI: 'ipfs://QmMeta',
      mintTxHash: '0xmint101',
      blockNumber: 100,
    });
  }

  it('is publicly accessible and returns chronological provenance history', async () => {
    await seedTicket('101');
    await Transaction.create([
      {
        txHash: '0xresell101',
        type: 'resell',
        tokenId: '101',
        fromWallet: '0x1111111111111111111111111111111111111111',
        toWallet: '0x2222222222222222222222222222222222222222',
        price: 0.08,
        timestamp: new Date('2026-09-02T10:00:00.000Z'),
        status: 'SUCCESS',
      },
      {
        txHash: '0xmint101',
        type: 'mint',
        tokenId: '101',
        fromWallet: ethers.ZeroAddress,
        toWallet: '0x1111111111111111111111111111111111111111',
        price: 0.05,
        timestamp: new Date('2026-09-01T10:00:00.000Z'),
        status: 'SUCCESS',
      },
    ]);

    const res = await request(app).get('/api/tickets/101/history');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.tokenId).toBe('101');
    expect(res.body.data.history).toHaveLength(2);
    expect(res.body.data.history[0]).toEqual({
      txHash: '0xmint101',
      type: 'mint',
      fromWallet: ethers.ZeroAddress,
      toWallet: '0x1111111111111111111111111111111111111111',
      price: 0.05,
      timestamp: '2026-09-01T10:00:00.000Z',
    });
    expect(res.body.data.history[1]).toEqual({
      txHash: '0xresell101',
      type: 'resell',
      fromWallet: '0x1111111111111111111111111111111111111111',
      toWallet: '0x2222222222222222222222222222222222222222',
      price: 0.08,
      timestamp: '2026-09-02T10:00:00.000Z',
    });
  });

  it('returns 404 when the ticket does not exist', async () => {
    const res = await request(app).get('/api/tickets/999/history');

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toBe('Ticket not found');
  });

  it('returns 400 when tokenId param is whitespace', async () => {
    const res = await request(app).get('/api/tickets/%20/history');

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });
});
