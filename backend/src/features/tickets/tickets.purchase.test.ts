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

jest.mock('@/shared/services/blockchain.service', () => ({
  blockchainService: {
    mintTicketOnChain: jest.fn(),
    verifyPaymentOnChain: jest.fn(),
  },
  withRetry: jest.fn(),
}));

import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import jwt from 'jsonwebtoken';
import { app } from '@/app';
import { Event } from '@/shared/models/event.model';
import { Ticket } from '@/shared/models/ticket.model';
import { Transaction } from '@/shared/models/transaction.model';
import { User } from '@/shared/models/user.model';
import { env } from '@/config/env';
import { blockchainService } from '@/shared/services/blockchain.service';

describe('POST /api/tickets/purchase Integration', () => {
  let mongoServer: MongoMemoryServer;
  const buyerWallet = '0x2222222222222222222222222222222222222222';
  let buyerToken: string;
  const PAY = '0x' + 'a'.repeat(64);

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    await Event.init();
    await Ticket.init();
    await Transaction.init();
    await User.init();

    const userId = new mongoose.Types.ObjectId().toString();
    buyerToken = jwt.sign(
      {
        sub: userId,
        userId,
        walletAddress: buyerWallet,
        role: 'buyer',
      },
      env.JWT_SECRET,
      { expiresIn: '1h' },
    );
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  afterEach(async () => {
    await Event.deleteMany({});
    await Ticket.deleteMany({});
    await Transaction.deleteMany({});
    await User.deleteMany({});
    jest.clearAllMocks();
  });

  async function createEvent(remainingQuota = 5) {
    const organizer = await User.create({
      walletAddress: '0x9999999999999999999999999999999999999999',
      email: 'organizer@test.com',
      name: 'Organizer',
      role: 'organizer',
    });
    return Event.create({
      organizerId: organizer._id,
      name: 'Festival 2026',
      description: 'Electric vibes',
      location: 'Jakarta',
      eventDate: new Date(Date.now() + 86400000),
      ticketPrice: 0.1,
      maxResalePrice: 0.2,
      saleDeadline: new Date(Date.now() + 3600000),
      totalCapacity: 10,
      remainingQuota,
      posterCID: 'QmPoster',
      metadataCID: 'ipfs://QmMeta',
      onChainEventId: 1,
      status: remainingQuota > 0 ? 'active' : 'soldout',
    });
  }

  it('should return 401 when Authorization header is missing', async () => {
    const res = await request(app).post('/api/tickets/purchase').send({ eventId: new mongoose.Types.ObjectId().toString() });
    expect(res.status).toBe(401);
  });

  it('should return 400 for invalid eventId format', async () => {
    const res = await request(app)
      .post('/api/tickets/purchase')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ eventId: 'invalid-id' });

    expect(res.status).toBe(400);
  });

  it('should return 201 with tokenId and txHash upon successful purchase', async () => {
    const event = await createEvent(5);

    (blockchainService.mintTicketOnChain as jest.Mock).mockResolvedValue({
      tokenId: '1',
      txHash: '0xintegrationTxHash',
      blockNumber: 1000,
    });

    const res = await request(app)
      .post('/api/tickets/purchase')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ eventId: event._id.toString(), paymentTxHash: PAY });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.tokenId).toBe('1');
    expect(res.body.data.txHash).toBe('0xintegrationTxHash');
  });

  it('should return 400 if event is sold out', async () => {
    const event = await createEvent(0);
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation();

    const res = await request(app)
      .post('/api/tickets/purchase')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ eventId: event._id.toString(), paymentTxHash: PAY });

    expect(res.status).toBe(400);
    expect(res.body.error || res.body.message).toContain('sold out');
    consoleSpy.mockRestore();
  });

  it('rejects malformed paymentTxHash', async () => {
    const res = await request(app)
      .post('/api/tickets/purchase')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ eventId: new mongoose.Types.ObjectId().toString(), paymentTxHash: '0x1234' });

    expect(res.status).toBe(400);
    expect(res.body.error || res.body.message).toContain('Invalid payment transaction hash');
  });
  describe('GET /api/tickets/purchase/eligibility/:eventId', () => {
    const url = (id: string) => `/api/tickets/purchase/eligibility/${id}`;

    it('requires authentication', async () => {
      const res = await request(app).get(url(new mongoose.Types.ObjectId().toString()));
      expect(res.status).toBe(401);
    });

    it('rejects a malformed event id', async () => {
      const res = await request(app).get(url('nope')).set('Authorization', `Bearer ${buyerToken}`);
      expect(res.status).toBe(400);
    });

    it('returns 404 for an unknown event', async () => {
      const res = await request(app)
        .get(url(new mongoose.Types.ObjectId().toString()))
        .set('Authorization', `Bearer ${buyerToken}`);
      expect(res.status).toBe(404);
    });

    it('allows a purchase and returns the payee for a paid event', async () => {
      const event = await createEvent(5);
      const res = await request(app).get(url(event._id.toString())).set('Authorization', `Bearer ${buyerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        eventId: event._id.toString(),
        held: 0,
        maxPerWallet: 4,
        canPurchase: true,
        reason: null,
        ticketPrice: 0.1,
        payeeWallet: '0x9999999999999999999999999999999999999999',
      });
    });

    it('counts held tickets and unconfirmed mints toward the 4-ticket limit', async () => {
      const event = await createEvent(5);
      for (let i = 0; i < 3; i++) {
        await Ticket.create({
          tokenId: `t${i}`,
          eventId: event._id,
          ownerWallet: buyerWallet,
          tokenURI: 'ipfs://x',
          mintTxHash: `0xmint${i}`,
          blockNumber: 1,
        });
      }

      let res = await request(app).get(url(event._id.toString())).set('Authorization', `Bearer ${buyerToken}`);
      expect(res.body.data.held).toBe(3);
      expect(res.body.data.canPurchase).toBe(true);

      await Transaction.create({
        txHash: '0x' + 'b'.repeat(64),
        type: 'mint',
        tokenId: '0',
        fromWallet: '0x0000000000000000000000000000000000000000',
        toWallet: buyerWallet,
        price: 0.1,
        timestamp: new Date(),
        status: 'PENDING_MINT',
        eventId: event._id,
      });

      res = await request(app).get(url(event._id.toString())).set('Authorization', `Bearer ${buyerToken}`);
      expect(res.body.data.held).toBe(4);
      expect(res.body.data.canPurchase).toBe(false);
      expect(res.body.data.reason).toContain('Ticket limit reached');
    });

    it('reports a sold-out event as not purchasable', async () => {
      const event = await createEvent(0);
      const res = await request(app).get(url(event._id.toString())).set('Authorization', `Bearer ${buyerToken}`);
      expect(res.body.data.canPurchase).toBe(false);
      expect(res.body.data.reason).toContain('sold out');
    });

    it('reports a passed sale deadline', async () => {
      const event = await createEvent(5);
      await Event.updateOne({ _id: event._id }, { saleDeadline: new Date(Date.now() - 1000) });
      const res = await request(app).get(url(event._id.toString())).set('Authorization', `Bearer ${buyerToken}`);
      expect(res.body.data.canPurchase).toBe(false);
      expect(res.body.data.reason).toContain('deadline');
    });

    it('returns no payee for a free event', async () => {
      const event = await createEvent(5);
      await Event.updateOne({ _id: event._id }, { ticketPrice: 0, maxResalePrice: 0 });
      const res = await request(app).get(url(event._id.toString())).set('Authorization', `Bearer ${buyerToken}`);
      expect(res.body.data.canPurchase).toBe(true);
      expect(res.body.data.payeeWallet).toBeNull();
    });
  });
});
