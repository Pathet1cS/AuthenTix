jest.mock('@/config/env', () => ({
  env: {
    JWT_SECRET: 'test-jwt-secret',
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
  blockchainService: {},
  withRetry: jest.fn().mockImplementation((fn) => fn()),
}));

jest.mock('@/shared/utils/ipfs', () => ({
  uploadImageToIpfs: jest.fn(),
  uploadJsonToIpfs: jest.fn(),
  toIpfsUri: (cid: string) => `ipfs://${cid}`,
}));

import request from 'supertest';
import { Types } from 'mongoose';
import { app } from '@/app';
import { setupTestDb, teardownTestDb, clearTestDb } from '@/shared/models/__tests__/setup';
import { User } from '@/shared/models/user.model';
import { Event } from '@/shared/models/event.model';
import { Ticket } from '@/shared/models/ticket.model';
import { Transaction } from '@/shared/models/transaction.model';
import { signToken } from '@/shared/utils/jwt';

const URL = '/api/organizer/analytics';

async function makeUser(wallet: string, role: 'buyer' | 'organizer' | 'admin') {
  const user = await User.create({ walletAddress: wallet, email: `${wallet}@test.com`, name: role, role });
  const token = signToken({ sub: user._id.toString(), walletAddress: wallet, role });
  return { id: user._id as Types.ObjectId, token };
}

function makeEvent(organizerId: Types.ObjectId, name: string, ticketPrice: number) {
  return Event.create({
    organizerId,
    name,
    description: 'desc',
    eventDate: new Date('2027-01-01'),
    location: 'Jakarta Convention Center',
    ticketPrice,
    maxResalePrice: ticketPrice * 2,
    saleDeadline: new Date('2026-12-31'),
    totalCapacity: 100,
    remainingQuota: 100,
    status: 'active',
  });
}

let tokenSeq = 0;
function makeTicket(eventId: Types.ObjectId, usedAt: Date | null = null) {
  tokenSeq += 1;
  return Ticket.create({
    tokenId: String(tokenSeq),
    eventId,
    ownerWallet: `0x${String(tokenSeq).padStart(40, 'a')}`,
    tokenURI: 'ipfs://meta',
    mintTxHash: `0xmint${tokenSeq}`,
    blockNumber: 1,
    isUsed: usedAt !== null,
    usedAt,
  });
}

describe('GET /api/organizer/analytics', () => {
  beforeAll(async () => {
    await setupTestDb();
  }, 30_000);

  afterAll(async () => {
    await teardownTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it('returns 401 without a token', async () => {
    const res = await request(app).get(URL);
    expect(res.status).toBe(401);
  });

  it('returns 403 for a buyer', async () => {
    const buyer = await makeUser('0x2222222222222222222222222222222222222222', 'buyer');
    const res = await request(app).get(URL).set('Authorization', `Bearer ${buyer.token}`);
    expect(res.status).toBe(403);
  });

  it('returns zeroed totals for an organizer with no events', async () => {
    const org = await makeUser('0x1111111111111111111111111111111111111111', 'organizer');
    const res = await request(app).get(URL).set('Authorization', `Bearer ${org.token}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      totals: { events: 0, ticketsSold: 0, revenue: 0, checkedIn: 0, attendanceRate: 0 },
      events: [],
      recentCheckIns: [],
    });
  });

  it('computes per-event and total stats for the caller only', async () => {
    const orgA = await makeUser('0x1111111111111111111111111111111111111111', 'organizer');
    const orgB = await makeUser('0x3333333333333333333333333333333333333333', 'organizer');

    const e1 = await makeEvent(orgA.id, 'E1', 0.1);
    const e2 = await makeEvent(orgA.id, 'E2', 0.5);
    const e3 = await makeEvent(orgB.id, 'E3', 1);

    await makeTicket(e1._id as Types.ObjectId, new Date());
    await makeTicket(e1._id as Types.ObjectId);
    await makeTicket(e1._id as Types.ObjectId);
    await makeTicket(e3._id as Types.ObjectId, new Date());
    await makeTicket(e3._id as Types.ObjectId, new Date());

    const res = await request(app).get(URL).set('Authorization', `Bearer ${orgA.token}`);
    expect(res.status).toBe(200);

    const { totals, events, recentCheckIns } = res.body.data;
    expect(events).toHaveLength(2);

    const s1 = events.find((e: { id: string }) => e.id === e1._id.toString());
    expect(s1).toMatchObject({ name: 'E1', ticketsSold: 3, checkedIn: 1, remainingQuota: 100, totalCapacity: 100 });
    expect(s1.revenue).toBeCloseTo(0.3);
    expect(s1.attendanceRate).toBeCloseTo(1 / 3);

    const s2 = events.find((e: { id: string }) => e.id === e2._id.toString());
    expect(s2).toMatchObject({ ticketsSold: 0, revenue: 0, checkedIn: 0, attendanceRate: 0 });

    expect(totals).toMatchObject({ events: 2, ticketsSold: 3, checkedIn: 1 });
    expect(totals.revenue).toBeCloseTo(0.3);
    expect(totals.attendanceRate).toBeCloseTo(1 / 3);

    expect(recentCheckIns).toHaveLength(1);
    expect(recentCheckIns[0].eventName).toBe('E1');
  });

  it('lists recent check-ins newest first with the redeem txHash', async () => {
    const org = await makeUser('0x1111111111111111111111111111111111111111', 'organizer');
    const ev = await makeEvent(org.id, 'Show', 0.1);

    const older = await makeTicket(ev._id as Types.ObjectId, new Date('2026-11-01T10:00:00Z'));
    const newer = await makeTicket(ev._id as Types.ObjectId, new Date('2026-11-01T11:00:00Z'));
    await Transaction.create({
      txHash: '0xredeem',
      type: 'redeem',
      tokenId: older.tokenId,
      fromWallet: older.ownerWallet,
      toWallet: older.ownerWallet,
      timestamp: new Date('2026-11-01T10:00:00Z'),
    });

    const res = await request(app).get(URL).set('Authorization', `Bearer ${org.token}`);
    const { recentCheckIns } = res.body.data;

    expect(recentCheckIns).toHaveLength(2);
    expect(recentCheckIns[0]).toMatchObject({
      tokenId: newer.tokenId,
      eventId: ev._id.toString(),
      eventName: 'Show',
      wallet: newer.ownerWallet,
      txHash: '',
    });
    expect(recentCheckIns[1]).toMatchObject({ tokenId: older.tokenId, txHash: '0xredeem' });
  });

  it('caps recent check-ins at 10', async () => {
    const org = await makeUser('0x1111111111111111111111111111111111111111', 'organizer');
    const ev = await makeEvent(org.id, 'Big', 0.1);
    for (let i = 0; i < 12; i += 1) {
      await makeTicket(ev._id as Types.ObjectId, new Date(Date.UTC(2026, 10, 1, i)));
    }

    const res = await request(app).get(URL).set('Authorization', `Bearer ${org.token}`);
    expect(res.body.data.recentCheckIns).toHaveLength(10);
    expect(res.body.data.totals.checkedIn).toBe(12);
  });

  it('lets an admin see their own events', async () => {
    const admin = await makeUser('0x4444444444444444444444444444444444444444', 'admin');
    await makeEvent(admin.id, 'Admin Event', 0);

    const res = await request(app).get(URL).set('Authorization', `Bearer ${admin.token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.events).toHaveLength(1);
    expect(res.body.data.events[0].name).toBe('Admin Event');
  });
});
