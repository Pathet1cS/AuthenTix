import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import {
  purchaseTicketService,
  MAX_TICKETS_PER_WALLET,
  getMyTicketsService,
  createResaleListingService,
  cancelResaleListingService,
  fulfillResalePurchaseService,
  getResaleMarketplaceService,
  verifyTicketService,
  getTicketHistoryService,
} from './tickets.service';
import { VerifyTicketPayload } from './tickets.validation';
import { Event } from '@/shared/models/event.model';
import { Ticket } from '@/shared/models/ticket.model';
import { Transaction } from '@/shared/models/transaction.model';
import { User } from '@/shared/models/user.model';
import { blockchainService } from '@/shared/services/blockchain.service';
import { TxOutcomeUnknownError } from '@/shared/services/txOutcome';
import { consumeNonce } from '@/shared/services/nonce.service';
import { verifyWalletSignature } from '@/shared/utils/signature';
import { ethers } from 'ethers';

jest.mock('@/shared/services/blockchain.service', () => ({
  blockchainService: {
    mintTicketOnChain: jest.fn(),
    verifyPaymentOnChain: jest.fn(),
    verifyListingCreatedOnChain: jest.fn(),
    verifyListingCancelledOnChain: jest.fn(),
    verifyListingSoldOnChain: jest.fn(),
    ownerOfOnChain: jest.fn(),
    markUsedOnChain: jest.fn(),
  },
  withRetry: jest.fn(),
}));

jest.mock('@/shared/services/nonce.service', () => ({
  consumeNonce: jest.fn(),
}));

jest.mock('@/shared/utils/signature', () => ({
  verifyWalletSignature: jest.fn(),
}));

describe('Ticket Purchase Service', () => {
  let mongoServer: MongoMemoryServer;
  const buyerWallet = '0x1111111111111111111111111111111111111111';
  const organizerWallet = '0x9999999999999999999999999999999999999999';
  const PAY = '0x' + 'a'.repeat(64);

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    await Event.init();
    await Ticket.init();
    await Transaction.init();
    await User.init();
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

  async function createTestEvent(overrides = {}) {
    const organizer =
      (await User.findOne({ walletAddress: organizerWallet })) ??
      (await User.create({
        walletAddress: organizerWallet,
        email: 'organizer@test.com',
        name: 'Organizer',
        role: 'organizer',
      }));
    return Event.create({
      organizerId: organizer._id,
      name: 'Test Concert',
      description: 'A great concert',
      location: 'Jakarta',
      eventDate: new Date(Date.now() + 86400000),
      ticketPrice: 0.05,
      maxResalePrice: 0.1,
      saleDeadline: new Date(Date.now() + 3600000),
      totalCapacity: 10,
      remainingQuota: 10,
      posterCID: 'QmPoster123',
      metadataCID: 'QmMetadata123',
      onChainEventId: 1,
      status: 'active',
      ...overrides,
    });
  }

  it('should successfully purchase a ticket, decrement quota, mint NFT and create Ticket and Transaction records', async () => {
    const event = await createTestEvent({ remainingQuota: 5 });

    (blockchainService.mintTicketOnChain as jest.Mock).mockResolvedValue({
      tokenId: '101',
      txHash: '0xmintSuccessHash',
      blockNumber: 12345,
    });

    const result = await purchaseTicketService(buyerWallet, event._id.toString(), PAY);

    expect(result.tokenId).toBe('101');
    expect(result.txHash).toBe('0xmintSuccessHash');

    // Verify quota decremented
    const updatedEvent = await Event.findById(event._id);
    expect(updatedEvent?.remainingQuota).toBe(4);

    // Verify Ticket created
    const ticket = await Ticket.findOne({ tokenId: '101' });
    expect(ticket).toBeTruthy();
    expect(ticket?.ownerWallet).toBe(buyerWallet.toLowerCase());
    expect(ticket?.tokenURI).toBe('ipfs://QmMetadata123');
    // AUDIT-07: the on-chain tokenURI is an ipfs:// URI, not a bare CID.
    expect(blockchainService.mintTicketOnChain).toHaveBeenCalledTimes(1);
    expect(blockchainService.mintTicketOnChain).toHaveBeenCalledWith({
      buyerWallet: buyerWallet.toLowerCase(),
      onChainEventId: 1,
      metadataURI: 'ipfs://QmMetadata123',
    });

    // Verify Transaction created
    const tx = await Transaction.findOne({ txHash: '0xmintSuccessHash' });
    expect(tx).toBeTruthy();
    expect(tx?.type).toBe('mint');
    expect(tx?.status).toBe('SUCCESS');
    expect(tx?.toWallet).toBe(buyerWallet.toLowerCase());
  });

  it('should update event status to soldout when remainingQuota reaches 0', async () => {
    const event = await createTestEvent({ remainingQuota: 1 });

    (blockchainService.mintTicketOnChain as jest.Mock).mockResolvedValue({
      tokenId: '102',
      txHash: '0xlastTicketHash',
      blockNumber: 12346,
    });

    await purchaseTicketService(buyerWallet, event._id.toString(), PAY);

    const updatedEvent = await Event.findById(event._id);
    expect(updatedEvent?.remainingQuota).toBe(0);
    expect(updatedEvent?.status).toBe('soldout');
  });

  // Free events: the pre-payment checks behave exactly as before.
  it('should reject purchase when event has remainingQuota = 0', async () => {
    const event = await createTestEvent({ ticketPrice: 0, remainingQuota: 0, status: 'soldout' });
    await expect(purchaseTicketService(buyerWallet, event._id.toString())).rejects.toThrow('Event is sold out');
  });

  it('should reject purchase when sale deadline has passed', async () => {
    const event = await createTestEvent({ ticketPrice: 0, saleDeadline: new Date(Date.now() - 1000) });
    await expect(purchaseTicketService(buyerWallet, event._id.toString())).rejects.toThrow('Ticket sale deadline has passed');
  });

  it('should handle failure recovery: record PENDING_MINT and log admin alert when mint fails all 3 times', async () => {
    const event = await createTestEvent({ remainingQuota: 2 });
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation();

    (blockchainService.mintTicketOnChain as jest.Mock).mockRejectedValue(new Error('RPC Provider unavailable'));

    await expect(purchaseTicketService(buyerWallet, event._id.toString(), PAY)).rejects.toThrow(
      'Minting failed after retries. Transaction queued as PENDING_MINT for recovery.',
    );

    // Verify admin alert logged
    expect(consoleSpy).toHaveBeenCalledWith(
      expect.stringContaining('[ADMIN_ALERT_PAID_NOT_MINTED]'),
      expect.objectContaining({ paymentTxHash: PAY, reason: 'RPC Provider unavailable' }),
    );

    // The claim row is the only record and stays traceable to the payment
    const pendingTxs = await Transaction.find({ status: 'PENDING_MINT' });
    expect(pendingTxs).toHaveLength(1);
    expect(pendingTxs[0].toWallet).toBe(buyerWallet.toLowerCase());
    expect(pendingTxs[0].paymentTxHash).toBe(PAY);

    consoleSpy.mockRestore();
  });

  it('free event mint failure still records a placeholder PENDING_MINT and MINT_FAILED alert', async () => {
    const event = await createTestEvent({ ticketPrice: 0 });
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation();
    (blockchainService.mintTicketOnChain as jest.Mock).mockRejectedValue(new Error('RPC Provider unavailable'));

    await expect(purchaseTicketService(buyerWallet, event._id.toString())).rejects.toThrow(
      'Minting failed after retries. Transaction queued as PENDING_MINT for recovery.',
    );

    expect(consoleSpy).toHaveBeenCalledWith(
      expect.stringContaining('[ADMIN_ALERT_MINT_FAILED]'),
      expect.anything(),
    );
    const pendingTx = await Transaction.findOne({ status: 'PENDING_MINT' });
    expect(pendingTx?.txHash).toMatch(/^pending_mint_/);
    expect(pendingTx?.paymentTxHash).toBeUndefined();

    consoleSpy.mockRestore();
  });

  describe('per-wallet ticket limit (AUDIT-01)', () => {
    async function giveTickets(eventId: unknown, count: number) {
      for (let i = 0; i < count; i++) {
        await Ticket.create({
          tokenId: `limit-${i}`,
          eventId,
          ownerWallet: buyerWallet,
          tokenURI: 'ipfs://QmLimit',
          mintTxHash: `0xlimit${i}`,
          blockNumber: 1,
        });
      }
    }

    it('free event: rejects a wallet at the limit without minting', async () => {
      const event = await createTestEvent({ ticketPrice: 0 });
      await giveTickets(event._id, MAX_TICKETS_PER_WALLET);

      await expect(purchaseTicketService(buyerWallet, event._id.toString())).rejects.toMatchObject({
        statusCode: 400,
        message: expect.stringContaining('Ticket limit reached'),
      });
      expect(blockchainService.mintTicketOnChain).not.toHaveBeenCalled();
      expect(await Transaction.countDocuments()).toBe(0);
      expect((await Event.findById(event._id))?.remainingQuota).toBe(10);
    });

    it('paid event: a buyer who already paid is rejected but the payment stays traceable for a refund', async () => {
      const event = await createTestEvent();
      await giveTickets(event._id, MAX_TICKETS_PER_WALLET);
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation();

      await expect(purchaseTicketService(buyerWallet, event._id.toString(), PAY)).rejects.toMatchObject({
        statusCode: 400,
        message: expect.stringContaining('Ticket limit reached'),
      });
      expect(blockchainService.mintTicketOnChain).not.toHaveBeenCalled();
      expect((await Transaction.findOne({ paymentTxHash: PAY }))?.status).toBe('PENDING_MINT');
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('[ADMIN_ALERT_PAID_NOT_MINTED]'),
        expect.objectContaining({ paymentTxHash: PAY }),
      );
      expect((await Event.findById(event._id))?.remainingQuota).toBe(10);
      consoleSpy.mockRestore();
    });

    it('counts an unconfirmed mint toward the limit, so a retry cannot mint past it', async () => {
      const event = await createTestEvent({ ticketPrice: 0 });
      await giveTickets(event._id, MAX_TICKETS_PER_WALLET - 1);
      await Transaction.create({
        txHash: '0x' + 'c'.repeat(64),
        type: 'mint',
        tokenId: '0',
        fromWallet: ethers.ZeroAddress,
        toWallet: buyerWallet,
        price: 0,
        timestamp: new Date(),
        status: 'PENDING_MINT',
        eventId: event._id,
      });

      await expect(purchaseTicketService(buyerWallet, event._id.toString())).rejects.toMatchObject({
        statusCode: 400,
        message: expect.stringContaining('Ticket limit reached'),
      });
      expect(blockchainService.mintTicketOnChain).not.toHaveBeenCalled();
    });

    it('allows a wallet below the limit', async () => {
      const event = await createTestEvent({ ticketPrice: 0 });
      await giveTickets(event._id, MAX_TICKETS_PER_WALLET - 1);
      (blockchainService.mintTicketOnChain as jest.Mock).mockResolvedValue({
        tokenId: '777',
        txHash: '0xmint777',
        blockNumber: 1,
      });

      await expect(purchaseTicketService(buyerWallet, event._id.toString())).resolves.toMatchObject({
        tokenId: '777',
      });
    });
  });

  describe('unconfirmed mint (AUDIT-05)', () => {
    const SENT = '0x' + 'b'.repeat(64);

    it('free event: records PENDING_MINT under the real tx hash and never re-mints', async () => {
      const event = await createTestEvent({ ticketPrice: 0 });
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation();
      (blockchainService.mintTicketOnChain as jest.Mock).mockRejectedValue(new TxOutcomeUnknownError(SENT));

      await expect(purchaseTicketService(buyerWallet, event._id.toString())).rejects.toMatchObject({
        statusCode: 500,
        message: expect.stringContaining('not yet confirmed'),
      });

      expect(blockchainService.mintTicketOnChain).toHaveBeenCalledTimes(1);
      const rows = await Transaction.find({});
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ txHash: SENT, status: 'PENDING_MINT' });
      // The seat goes back; the listener takes it again if the mint lands.
      expect((await Event.findById(event._id))?.remainingQuota).toBe(10);
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('[ADMIN_ALERT_MINT_UNCONFIRMED]'),
        expect.objectContaining({ mintTxHash: SENT }),
      );
      consoleSpy.mockRestore();
    });

    it('paid event: points the payment claim at the real mint hash', async () => {
      const event = await createTestEvent();
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation();
      (blockchainService.mintTicketOnChain as jest.Mock).mockRejectedValue(new TxOutcomeUnknownError(SENT));

      await expect(purchaseTicketService(buyerWallet, event._id.toString(), PAY)).rejects.toMatchObject({
        statusCode: 500,
      });

      const rows = await Transaction.find({});
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ txHash: SENT, status: 'PENDING_MINT', paymentTxHash: PAY });
      consoleSpy.mockRestore();
    });

    it('releases the last seat and reopens a sold-out event', async () => {
      const event = await createTestEvent({ ticketPrice: 0, remainingQuota: 1 });
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation();
      (blockchainService.mintTicketOnChain as jest.Mock).mockRejectedValue(new TxOutcomeUnknownError(SENT));

      await expect(purchaseTicketService(buyerWallet, event._id.toString())).rejects.toMatchObject({
        statusCode: 500,
      });

      const after = await Event.findById(event._id);
      expect(after?.remainingQuota).toBe(1);
      expect(after?.status).toBe('active');
      consoleSpy.mockRestore();
    });

    it('paid event: if the listener indexed the mint first, the claim is settled onto it', async () => {
      const event = await createTestEvent();
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation();
      (blockchainService.mintTicketOnChain as jest.Mock).mockImplementation(async () => {
        await Transaction.create({
          txHash: SENT,
          type: 'mint',
          tokenId: '55',
          fromWallet: ethers.ZeroAddress,
          toWallet: buyerWallet,
          price: 0,
          timestamp: new Date(),
          status: 'SUCCESS',
        });
        throw new TxOutcomeUnknownError(SENT);
      });

      await expect(purchaseTicketService(buyerWallet, event._id.toString(), PAY)).rejects.toMatchObject({
        statusCode: 500,
      });

      const rows = await Transaction.find({});
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ txHash: SENT, tokenId: '55', status: 'SUCCESS', paymentTxHash: PAY });
      consoleSpy.mockRestore();
    });
  });

  describe('paid purchase payment', () => {
    const mintOk = { tokenId: '101', txHash: '0xmintSuccessHash', blockNumber: 12345 };

    it('requires a payment hash for a paid event', async () => {
      const event = await createTestEvent();

      await expect(purchaseTicketService(buyerWallet, event._id.toString())).rejects.toMatchObject({
        message: 'Payment transaction hash is required for paid events',
        statusCode: 400,
      });
      expect(blockchainService.mintTicketOnChain).not.toHaveBeenCalled();
    });

    it('free event purchases without a payment hash', async () => {
      const event = await createTestEvent({ ticketPrice: 0 });
      (blockchainService.mintTicketOnChain as jest.Mock).mockResolvedValue(mintOk);

      const result = await purchaseTicketService(buyerWallet, event._id.toString());

      expect(result.txHash).toBe('0xmintSuccessHash');
      expect(blockchainService.verifyPaymentOnChain).not.toHaveBeenCalled();
    });

    it('verifies payment against organizer wallet and price', async () => {
      const event = await createTestEvent();
      (blockchainService.mintTicketOnChain as jest.Mock).mockResolvedValue(mintOk);

      await purchaseTicketService(buyerWallet, event._id.toString(), PAY);

      expect(blockchainService.verifyPaymentOnChain).toHaveBeenCalledWith({
        txHash: PAY,
        fromWallet: buyerWallet,
        toWallet: organizerWallet,
        minValueWei: ethers.parseEther('0.05'),
      });
    });

    it('success updates the claim row', async () => {
      const event = await createTestEvent();
      (blockchainService.mintTicketOnChain as jest.Mock).mockResolvedValue(mintOk);

      await purchaseTicketService(buyerWallet, event._id.toString(), PAY);

      const txs = await Transaction.find({});
      expect(txs).toHaveLength(1);
      expect(txs[0]).toMatchObject({
        txHash: '0xmintSuccessHash',
        status: 'SUCCESS',
        paymentTxHash: PAY,
        tokenId: '101',
      });
    });

    it('rejects a reused payment hash in different case', async () => {
      const event = await createTestEvent();
      (blockchainService.mintTicketOnChain as jest.Mock).mockResolvedValue(mintOk);

      await purchaseTicketService(buyerWallet, event._id.toString(), PAY);
      await expect(
        purchaseTicketService(buyerWallet, event._id.toString(), PAY.toUpperCase().replace('0X', '0x')),
      ).rejects.toMatchObject({ message: 'Payment transaction already used', statusCode: 409 });

      expect(blockchainService.mintTicketOnChain).toHaveBeenCalledTimes(1);
    });

    it('pending payment leaves no claim', async () => {
      const event = await createTestEvent({ remainingQuota: 5 });
      (blockchainService.verifyPaymentOnChain as jest.Mock).mockRejectedValueOnce(
        Object.assign(new Error('Payment transaction failed or was not mined on-chain'), { statusCode: 400 }),
      );

      await expect(purchaseTicketService(buyerWallet, event._id.toString(), PAY)).rejects.toMatchObject({
        statusCode: 400,
      });

      expect(await Transaction.countDocuments()).toBe(0);
      expect((await Event.findById(event._id))?.remainingQuota).toBe(5);
    });

    it('sold out after paying keeps PENDING_MINT', async () => {
      const event = await createTestEvent({ remainingQuota: 0, status: 'soldout' });
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation();

      await expect(purchaseTicketService(buyerWallet, event._id.toString(), PAY)).rejects.toMatchObject({
        message: 'Event is sold out',
        statusCode: 400,
      });

      const row = await Transaction.findOne({ paymentTxHash: PAY });
      expect(row?.status).toBe('PENDING_MINT');
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('[ADMIN_ALERT_PAID_NOT_MINTED]'),
        expect.objectContaining({ paymentTxHash: PAY, reason: 'Event is sold out' }),
      );
      consoleSpy.mockRestore();
    });

    it('listener-first mint row', async () => {
      const event = await createTestEvent();
      await Transaction.create({
        txHash: '0xmintSuccessHash',
        type: 'mint',
        tokenId: '101',
        fromWallet: ethers.ZeroAddress,
        toWallet: buyerWallet,
        price: 0,
        timestamp: new Date(),
        status: 'SUCCESS',
      });
      (blockchainService.mintTicketOnChain as jest.Mock).mockResolvedValue(mintOk);

      await purchaseTicketService(buyerWallet, event._id.toString(), PAY);

      const rows = await Transaction.find({ txHash: '0xmintSuccessHash' });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ paymentTxHash: PAY, status: 'SUCCESS', tokenId: '101', price: 0.05 });
      expect(await Transaction.countDocuments({ txHash: /^pending_mint_/ })).toBe(0);
    });

    it('listener-first ticket row', async () => {
      const event = await createTestEvent();
      await Ticket.create({
        tokenId: '101',
        eventId: event._id,
        ownerWallet: buyerWallet,
        tokenURI: event.metadataCID,
        mintTxHash: '0xmintSuccessHash',
        blockNumber: 12345,
      });
      (blockchainService.mintTicketOnChain as jest.Mock).mockResolvedValue(mintOk);

      const result = await purchaseTicketService(buyerWallet, event._id.toString(), PAY);

      expect(result.tokenId).toBe('101');
      const row = await Transaction.findOne({ paymentTxHash: PAY });
      expect(row).toMatchObject({ txHash: '0xmintSuccessHash', status: 'SUCCESS' });
      expect(await Transaction.countDocuments({ status: 'PENDING_MINT' })).toBe(0);
    });

    it('restores remainingQuota and active status when mintTicketOnChain fails', async () => {
      const event = await createTestEvent({ remainingQuota: 1, totalCapacity: 10 });
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation();
      (blockchainService.mintTicketOnChain as jest.Mock).mockRejectedValueOnce(new Error('Relayer out of gas'));

      await expect(purchaseTicketService(buyerWallet, event._id.toString(), PAY)).rejects.toMatchObject({
        statusCode: 500,
      });

      const updated = await Event.findById(event._id);
      expect(updated?.remainingQuota).toBe(1);
      expect(updated?.status).toBe('active');
      consoleSpy.mockRestore();
    });

    it('succeeds on a free event when the listener already indexed the mint transaction', async () => {
      const event = await createTestEvent({ ticketPrice: 0, maxResalePrice: 0 });
      await Transaction.create({
        txHash: '0xmintSuccessHash',
        type: 'mint',
        tokenId: '101',
        fromWallet: ethers.ZeroAddress,
        toWallet: buyerWallet,
        price: 0,
        timestamp: new Date(),
        status: 'SUCCESS',
      });
      (blockchainService.mintTicketOnChain as jest.Mock).mockResolvedValueOnce(mintOk);

      const result = await purchaseTicketService(buyerWallet, event._id.toString());

      expect(result).toEqual({ tokenId: '101', txHash: '0xmintSuccessHash' });
      expect(await Transaction.countDocuments({ status: 'PENDING_MINT' })).toBe(0);
    });

    it('verifies payment for sub-micro ETH prices without scientific-notation crash', async () => {
      const event = await createTestEvent({ ticketPrice: 0.0000001, maxResalePrice: 0.0000002 });
      (blockchainService.mintTicketOnChain as jest.Mock).mockResolvedValueOnce(mintOk);

      await purchaseTicketService(buyerWallet, event._id.toString(), PAY);

      expect(blockchainService.verifyPaymentOnChain).toHaveBeenCalledWith(
        expect.objectContaining({
          minValueWei: ethers.parseEther('0.0000001'),
        }),
      );
    });

    it('minted but claim not settled alerts as minted-unsettled', async () => {
      const event = await createTestEvent();
      (blockchainService.mintTicketOnChain as jest.Mock).mockResolvedValue(mintOk);
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation();
      const updateSpy = jest.spyOn(Transaction, 'updateOne').mockRejectedValueOnce(new Error('db down'));

      try {
        await expect(purchaseTicketService(buyerWallet, event._id.toString(), PAY)).rejects.toMatchObject({
          statusCode: 500,
        });

        expect(consoleSpy).toHaveBeenCalledWith(
          expect.stringContaining('[ADMIN_ALERT_PAID_MINTED_UNSETTLED]'),
          expect.objectContaining({ paymentTxHash: PAY, mintTxHash: '0xmintSuccessHash', tokenId: '101' }),
        );
        expect(consoleSpy).not.toHaveBeenCalledWith(
          expect.stringContaining('[ADMIN_ALERT_PAID_NOT_MINTED]'),
          expect.anything(),
        );
        const row = await Transaction.findOne({ paymentTxHash: PAY });
        expect(row).toMatchObject({ status: 'PENDING_MINT', tokenId: '101' });
      } finally {
        updateSpy.mockRestore();
        consoleSpy.mockRestore();
      }
    });
  });

  describe('getMyTicketsService', () => {
    it('should return paginated tickets owned by the wallet and populate event details', async () => {
      const event = await createTestEvent();
      await Ticket.create({
        tokenId: '101',
        eventId: event._id,
        ownerWallet: buyerWallet,
        tokenURI: 'ipfs://Qm101',
        mintTxHash: '0xmint101',
        blockNumber: 1,
        isUsed: false,
        isListed: false,
      });

      const res = await getMyTicketsService(buyerWallet, { status: 'all', page: 1, limit: 10 });
      expect(res.tickets.length).toBe(1);
      expect(res.tickets[0].tokenId).toBe('101');
      expect((res.tickets[0].eventId as any).name).toBe('Test Concert');
      expect(res.pagination.total).toBe(1);
    });

    it('should filter tickets accurately by status: active, resale, used', async () => {
      const event = await createTestEvent();
      await Ticket.create([
        {
          tokenId: '201',
          eventId: event._id,
          ownerWallet: buyerWallet,
          tokenURI: 'ipfs://Qm201',
          mintTxHash: '0xmint201',
          blockNumber: 1,
          isUsed: false,
          isListed: false,
        },
        {
          tokenId: '202',
          eventId: event._id,
          ownerWallet: buyerWallet,
          tokenURI: 'ipfs://Qm202',
          mintTxHash: '0xmint202',
          blockNumber: 1,
          isUsed: false,
          isListed: true,
          resalePrice: 0.08,
        },
        {
          tokenId: '203',
          eventId: event._id,
          ownerWallet: buyerWallet,
          tokenURI: 'ipfs://Qm203',
          mintTxHash: '0xmint203',
          blockNumber: 1,
          isUsed: true,
          usedAt: new Date(),
          isListed: false,
        },
      ]);

      const activeRes = await getMyTicketsService(buyerWallet, { status: 'active' });
      expect(activeRes.tickets.map((t: any) => t.tokenId)).toEqual(['201']);

      const resaleRes = await getMyTicketsService(buyerWallet, { status: 'resale' });
      expect(resaleRes.tickets.map((t: any) => t.tokenId)).toEqual(['202']);

      const usedRes = await getMyTicketsService(buyerWallet, { status: 'used' });
      expect(usedRes.tickets.map((t: any) => t.tokenId)).toEqual(['203']);
    });
  });

  describe('createResaleListingService', () => {
    it('should successfully list a ticket for resale after on-chain verification', async () => {
      const event = await createTestEvent({ maxResalePrice: 0.1 });
      const ticket = await Ticket.create({
        tokenId: '301',
        eventId: event._id,
        ownerWallet: buyerWallet,
        tokenURI: 'ipfs://Qm301',
        mintTxHash: '0xmint301',
        blockNumber: 1,
        isUsed: false,
        isListed: false,
      });

      (blockchainService.verifyListingCreatedOnChain as jest.Mock).mockResolvedValue({ blockNumber: 50 });

      const res = await createResaleListingService(buyerWallet, {
        tokenId: '301',
        price: 0.08,
        txHash: '0x301listtx',
      });

      expect(res.isListed).toBe(true);
      expect(res.resalePrice).toBe(0.08);

      const updatedTicket = await Ticket.findById(ticket._id);
      expect(updatedTicket?.isListed).toBe(true);
      expect(updatedTicket?.resalePrice).toBe(0.08);

      const tx = await Transaction.findOne({ txHash: '0x301listtx' });
      expect(tx).toBeTruthy();
      expect(tx?.type).toBe('resell');
      expect(tx?.price).toBe(0.08);
      expect(tx?.toWallet).toBe(ethers.ZeroAddress);
    });

    it('rejects a reused listing tx hash with 409 and leaves the ticket unlisted (AUDIT-04)', async () => {
      const event = await createTestEvent({ maxResalePrice: 0.1 });
      await Transaction.create({
        txHash: '0xoldlist',
        type: 'resell',
        tokenId: '310',
        fromWallet: buyerWallet,
        toWallet: ethers.ZeroAddress,
        price: 0.05,
        timestamp: new Date(),
        status: 'SUCCESS',
      });
      await Ticket.create({
        tokenId: '310',
        eventId: event._id,
        ownerWallet: buyerWallet,
        tokenURI: 'ipfs://Qm310',
        mintTxHash: '0xmint310',
        blockNumber: 1,
        isListed: false,
      });
      (blockchainService.verifyListingCreatedOnChain as jest.Mock).mockResolvedValue({ blockNumber: 50 });

      await expect(
        createResaleListingService(buyerWallet, { tokenId: '310', price: 0.05, txHash: '0xoldlist' }),
      ).rejects.toMatchObject({ statusCode: 409, message: 'Transaction hash already used' });
      expect((await Ticket.findOne({ tokenId: '310' }))?.isListed).toBe(false);
    });

    it('should throw 403 if user is not ticket owner', async () => {
      const event = await createTestEvent();
      await Ticket.create({
        tokenId: '302',
        eventId: event._id,
        ownerWallet: '0xdifferentowner',
        tokenURI: 'ipfs://Qm302',
        mintTxHash: '0xmint302',
        blockNumber: 1,
      });

      await expect(
        createResaleListingService(buyerWallet, { tokenId: '302', price: 0.08, txHash: '0xtx' }),
      ).rejects.toThrow('You do not own this ticket');
    });

    it('should throw 400 if ticket is already used', async () => {
      const event = await createTestEvent();
      await Ticket.create({
        tokenId: '303',
        eventId: event._id,
        ownerWallet: buyerWallet,
        tokenURI: 'ipfs://Qm303',
        mintTxHash: '0xmint303',
        blockNumber: 1,
        isUsed: true,
      });

      await expect(
        createResaleListingService(buyerWallet, { tokenId: '303', price: 0.08, txHash: '0xtx' }),
      ).rejects.toThrow('Cannot list an already redeemed ticket');
    });

    it('should throw 409 if ticket is already listed', async () => {
      const event = await createTestEvent();
      await Ticket.create({
        tokenId: '304',
        eventId: event._id,
        ownerWallet: buyerWallet,
        tokenURI: 'ipfs://Qm304',
        mintTxHash: '0xmint304',
        blockNumber: 1,
        isListed: true,
        resalePrice: 0.08,
      });

      await expect(
        createResaleListingService(buyerWallet, { tokenId: '304', price: 0.08, txHash: '0xtx' }),
      ).rejects.toThrow('Ticket is already listed for resale');
    });

    it('should throw 400 if price exceeds maxResalePrice cap', async () => {
      const event = await createTestEvent({ maxResalePrice: 0.05 });
      await Ticket.create({
        tokenId: '305',
        eventId: event._id,
        ownerWallet: buyerWallet,
        tokenURI: 'ipfs://Qm305',
        mintTxHash: '0xmint305',
        blockNumber: 1,
      });

      await expect(
        createResaleListingService(buyerWallet, { tokenId: '305', price: 0.08, txHash: '0xtx' }),
      ).rejects.toThrow('Resale price exceeds maximum allowed cap of 0.05 ETH');
    });

    it('should throw 400 if saleDeadline has passed', async () => {
      const event = await createTestEvent({ saleDeadline: new Date(Date.now() - 3600000) });
      await Ticket.create({
        tokenId: '306',
        eventId: event._id,
        ownerWallet: buyerWallet,
        tokenURI: 'ipfs://Qm306',
        mintTxHash: '0xmint306',
        blockNumber: 1,
      });

      await expect(
        createResaleListingService(buyerWallet, { tokenId: '306', price: 0.05, txHash: '0xtx' }),
      ).rejects.toThrow('Event sale deadline has passed');
    });
  });

  describe('cancelResaleListingService', () => {
    it('should cancel active resale listing and reset ticket state', async () => {
      const event = await createTestEvent();
      const ticket = await Ticket.create({
        tokenId: '401',
        eventId: event._id,
        ownerWallet: buyerWallet,
        tokenURI: 'ipfs://Qm401',
        mintTxHash: '0xmint401',
        blockNumber: 1,
        isListed: true,
        resalePrice: 0.08,
        listingTxHash: '0xlisttx',
      });

      (blockchainService.verifyListingCancelledOnChain as jest.Mock).mockResolvedValue({ blockNumber: 60 });

      const res = await cancelResaleListingService(buyerWallet, '401', '0xcanceltx');
      expect(res.isListed).toBe(false);
      expect(res.resalePrice).toBeNull();

      const updated = await Ticket.findById(ticket._id);
      expect(updated?.isListed).toBe(false);
      expect(updated?.resalePrice).toBeNull();
      expect(updated?.listingTxHash).toBe('');
    });

    it('should throw 400 if ticket is not listed', async () => {
      const event = await createTestEvent();
      await Ticket.create({
        tokenId: '402',
        eventId: event._id,
        ownerWallet: buyerWallet,
        tokenURI: 'ipfs://Qm402',
        mintTxHash: '0xmint402',
        blockNumber: 1,
        isListed: false,
      });

      await expect(cancelResaleListingService(buyerWallet, '402', '0xcanceltx')).rejects.toThrow(
        'Ticket is not currently listed for resale',
      );
    });
  });

  describe('fulfillResalePurchaseService', () => {
    it('should transfer ownership to buyer and log resell transaction', async () => {
      const sellerWallet = '0x9999999999999999999999999999999999999999';
      const event = await createTestEvent();
      const ticket = await Ticket.create({
        tokenId: '501',
        eventId: event._id,
        ownerWallet: sellerWallet,
        tokenURI: 'ipfs://Qm501',
        mintTxHash: '0xmint501',
        blockNumber: 1,
        isListed: true,
        resalePrice: 0.08,
      });

      (blockchainService.verifyListingSoldOnChain as jest.Mock).mockResolvedValue({
        sellerWallet,
        priceWei: ethers.parseEther('0.08'),
        blockNumber: 70,
      });

      const res = await fulfillResalePurchaseService(buyerWallet, {
        tokenId: '501',
        txHash: '0xbuytx501',
      });

      expect(res.ownerWallet).toBe(buyerWallet.toLowerCase());
      expect(res.isListed).toBe(false);

      const updated = await Ticket.findById(ticket._id);
      expect(updated?.ownerWallet).toBe(buyerWallet.toLowerCase());
      expect(updated?.isListed).toBe(false);
      expect(updated?.resalePrice).toBeNull();
      expect(updated?.lastTransferTxHash).toBe('0xbuytx501');

      const tx = await Transaction.findOne({ txHash: '0xbuytx501' });
      expect(tx).toBeTruthy();
      expect(tx?.type).toBe('resell');
      expect(tx?.fromWallet).toBe(sellerWallet.toLowerCase());
      expect(tx?.toWallet).toBe(buyerWallet.toLowerCase());
      expect(tx?.price).toBe(0.08);
    });

    it('rejects a replayed sale hash without handing the ticket back (AUDIT-04)', async () => {
      const sellerA = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
      const event = await createTestEvent();
      // A sold to buyer B with 0xsaleAB; B has since relisted the ticket.
      await Transaction.create({
        txHash: '0xsaleab',
        type: 'resell',
        tokenId: '510',
        fromWallet: sellerA,
        toWallet: buyerWallet,
        price: 0.08,
        timestamp: new Date(),
        status: 'SUCCESS',
      });
      const thirdOwner = '0xcccccccccccccccccccccccccccccccccccccccc';
      await Ticket.create({
        tokenId: '510',
        eventId: event._id,
        ownerWallet: thirdOwner,
        tokenURI: 'ipfs://Qm510',
        mintTxHash: '0xmint510',
        blockNumber: 1,
        isListed: true,
        resalePrice: 0.08,
      });
      (blockchainService.verifyListingSoldOnChain as jest.Mock).mockResolvedValue({
        sellerWallet: sellerA,
        priceWei: ethers.parseEther('0.08'),
        blockNumber: 70,
      });

      await expect(
        fulfillResalePurchaseService(buyerWallet, { tokenId: '510', txHash: '0xsaleab' }),
      ).rejects.toMatchObject({ statusCode: 409 });

      const ticket = await Ticket.findOne({ tokenId: '510' });
      expect(ticket?.ownerWallet).toBe(thirdOwner);
      expect(ticket?.isListed).toBe(true);
    });

    it('rejects a sale whose on-chain seller is not the listed owner, leaving no row (AUDIT-04)', async () => {
      const event = await createTestEvent();
      const owner = '0xcccccccccccccccccccccccccccccccccccccccc';
      await Ticket.create({
        tokenId: '511',
        eventId: event._id,
        ownerWallet: owner,
        tokenURI: 'ipfs://Qm511',
        mintTxHash: '0xmint511',
        blockNumber: 1,
        isListed: true,
        resalePrice: 0.08,
      });
      (blockchainService.verifyListingSoldOnChain as jest.Mock).mockResolvedValue({
        sellerWallet: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        priceWei: ethers.parseEther('0.08'),
        blockNumber: 70,
      });

      (blockchainService.ownerOfOnChain as jest.Mock).mockResolvedValue(owner);

      await expect(
        fulfillResalePurchaseService(buyerWallet, { tokenId: '511', txHash: '0xoldsale511' }),
      ).rejects.toMatchObject({ statusCode: 409 });

      expect((await Ticket.findOne({ tokenId: '511' }))?.ownerWallet).toBe(owner);
      expect(await Transaction.countDocuments({ txHash: '0xoldsale511' })).toBe(0);
    });

    it('settles a valid sale from the chain when MongoDB has a stale owner', async () => {
      // MongoDB still shows A's listing; on-chain, B (unrecorded) resold to the caller.
      const staleOwner = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
      const seller = '0xdddddddddddddddddddddddddddddddddddddddd';
      const event = await createTestEvent();
      await Ticket.create({
        tokenId: '512',
        eventId: event._id,
        ownerWallet: staleOwner,
        tokenURI: 'ipfs://Qm512',
        mintTxHash: '0xmint512',
        blockNumber: 1,
        isListed: true,
      });
      (blockchainService.verifyListingSoldOnChain as jest.Mock).mockResolvedValue({
        sellerWallet: seller,
        priceWei: ethers.parseEther('0.05'),
        blockNumber: 70,
      });
      (blockchainService.ownerOfOnChain as jest.Mock).mockResolvedValue(buyerWallet.toLowerCase());

      const res = await fulfillResalePurchaseService(buyerWallet, { tokenId: '512', txHash: '0xsale512' });

      expect(res.ownerWallet).toBe(buyerWallet.toLowerCase());
      expect(await Transaction.countDocuments({ txHash: '0xsale512' })).toBe(1);
    });

    it('should throw 400 if ticket is not listed', async () => {
      const event = await createTestEvent();
      await Ticket.create({
        tokenId: '502',
        eventId: event._id,
        ownerWallet: '0xseller',
        tokenURI: 'ipfs://Qm502',
        mintTxHash: '0xmint502',
        blockNumber: 1,
        isListed: false,
      });

      await expect(
        fulfillResalePurchaseService(buyerWallet, { tokenId: '502', txHash: '0xtx' }),
      ).rejects.toThrow('Ticket is not listed for resale');
    });
  });

  describe('getResaleMarketplaceService', () => {
    it('should return only active listings with event details and support sorting', async () => {
      const event1 = await createTestEvent({ name: 'Event A', onChainEventId: 601 });
      const event2 = await createTestEvent({ name: 'Event B', onChainEventId: 602 });

      await Ticket.create([
        {
          tokenId: '601',
          eventId: event1._id,
          ownerWallet: '0xwallet1',
          tokenURI: 'ipfs://Qm601',
          mintTxHash: '0x1',
          blockNumber: 1,
          isListed: true,
          resalePrice: 0.05,
        },
        {
          tokenId: '602',
          eventId: event1._id,
          ownerWallet: '0xwallet2',
          tokenURI: 'ipfs://Qm602',
          mintTxHash: '0x2',
          blockNumber: 1,
          isListed: true,
          resalePrice: 0.08,
        },
        {
          tokenId: '603',
          eventId: event2._id,
          ownerWallet: '0xwallet3',
          tokenURI: 'ipfs://Qm603',
          mintTxHash: '0x3',
          blockNumber: 1,
          isListed: false,
        },
      ]);

      const allResale = await getResaleMarketplaceService({ sortBy: 'price_desc' });
      expect(allResale.listings.length).toBe(2);
      expect(allResale.listings[0].resalePrice).toBe(0.08);
      expect(allResale.listings[1].resalePrice).toBe(0.05);

      const filtered = await getResaleMarketplaceService({ eventId: event1._id.toString() });
      expect(filtered.listings.length).toBe(2);
    });
  });

  describe('verifyTicketService', () => {
    const holderWallet = '0x4444444444444444444444444444444444444444';
    const adminScanner = { userId: 'admin-user-id', role: 'admin' as const };
    let currentEventId = '';

    function buildPayload(overrides: Partial<VerifyTicketPayload> = {}): VerifyTicketPayload {
      return {
        tokenId: '900',
        walletAddress: holderWallet,
        nonce: 'qr-nonce-1',
        expiresAt: Math.floor((Date.now() + 10_000) / 1000),
        signature: '0xsig',
        eventId: currentEventId,
        ...overrides,
      };
    }

    async function createTestTicket(overrides = {}) {
      const event = await createTestEvent();
      currentEventId = event._id.toString();
      return Ticket.create({
        tokenId: '900',
        eventId: event._id,
        ownerWallet: holderWallet,
        tokenURI: 'ipfs://Qm900',
        mintTxHash: '0xmint900',
        blockNumber: 100,
        isUsed: false,
        ...overrides,
      });
    }

    beforeEach(() => {
      (consumeNonce as jest.Mock).mockResolvedValue(undefined);
      (verifyWalletSignature as jest.Mock).mockResolvedValue(true);
      (blockchainService.ownerOfOnChain as jest.Mock).mockResolvedValue(holderWallet);
    });

    it('should reject an expired QR payload', async () => {
      await createTestTicket();
      const payload = buildPayload({ expiresAt: Math.floor((Date.now() - 1000) / 1000) });

      await expect(verifyTicketService(payload, adminScanner)).rejects.toMatchObject({
        message: 'QR code has expired',
        statusCode: 401,
      });
    });

    it('should reject a QR payload signed too far in the future', async () => {
      await createTestTicket();
      const payload = buildPayload({ expiresAt: Math.floor((Date.now() + 60_000) / 1000) });

      await expect(verifyTicketService(payload, adminScanner)).rejects.toMatchObject({
        message: 'Invalid QR code timestamp',
        statusCode: 401,
      });
    });

    it('should reject a replayed nonce', async () => {
      await createTestTicket();
      (consumeNonce as jest.Mock).mockRejectedValue(
        Object.assign(new Error('Nonce has already been used'), { statusCode: 401 }),
      );

      await expect(verifyTicketService(buildPayload(), adminScanner)).rejects.toMatchObject({
        message: 'Nonce has already been used',
      });
    });

    it('should reject an invalid signature', async () => {
      await createTestTicket();
      (verifyWalletSignature as jest.Mock).mockResolvedValue(false);

      await expect(verifyTicketService(buildPayload(), adminScanner)).rejects.toMatchObject({
        message: 'Invalid signature',
        statusCode: 401,
      });
    });

    it('should return 404 when the ticket does not exist', async () => {
      await expect(verifyTicketService(buildPayload({ tokenId: 'missing' }), adminScanner)).rejects.toMatchObject({
        message: 'Ticket not found',
        statusCode: 404,
      });
    });

    it('should return 409 when the ticket is already used (fast path)', async () => {
      await createTestTicket({ isUsed: true, usedAt: new Date() });

      await expect(verifyTicketService(buildPayload(), adminScanner)).rejects.toMatchObject({
        statusCode: 409,
      });
      expect(blockchainService.ownerOfOnChain).not.toHaveBeenCalled();
    });

    it('should return 409 on a concurrent double-scan race and not reach the chain', async () => {
      await createTestTicket();
      jest.spyOn(Ticket, 'findOneAndUpdate').mockResolvedValueOnce(null as any);

      await expect(verifyTicketService(buildPayload(), adminScanner)).rejects.toMatchObject({
        statusCode: 409,
      });
      expect(blockchainService.ownerOfOnChain).not.toHaveBeenCalled();
    });

    it('should roll back and reject when the on-chain owner does not match', async () => {
      await createTestTicket();
      (blockchainService.ownerOfOnChain as jest.Mock).mockResolvedValue(
        '0x9999999999999999999999999999999999999999',
      );

      await expect(verifyTicketService(buildPayload(), adminScanner)).rejects.toMatchObject({
        message: 'On-chain owner does not match ticket holder',
        statusCode: 403,
      });

      const ticket = await Ticket.findOne({ tokenId: '900' });
      expect(ticket?.isUsed).toBe(false);
      expect(ticket?.usedAt).toBeNull();
    });

    it('should roll back, log a FAILED transaction, and reject when redemption is exhausted', async () => {
      await createTestTicket();
      (blockchainService.markUsedOnChain as jest.Mock).mockRejectedValue(new Error('RPC unavailable'));

      await expect(verifyTicketService(buildPayload(), adminScanner)).rejects.toMatchObject({
        message: 'Failed to record redemption on-chain after retries',
        statusCode: 502,
      });

      const ticket = await Ticket.findOne({ tokenId: '900' });
      expect(ticket?.isUsed).toBe(false);
      expect(ticket?.usedAt).toBeNull();

      const failedTx = await Transaction.findOne({ tokenId: '900', status: 'FAILED' });
      expect(failedTx).toBeTruthy();
      expect(failedTx?.type).toBe('redeem');
    });

    it('should reject a ticket from a different event than the one the scanner selected, even for an admin', async () => {
      await createTestTicket();
      const payload = buildPayload({ eventId: 'a'.repeat(24) });

      await expect(verifyTicketService(payload, adminScanner)).rejects.toMatchObject({ statusCode: 403 });
      const ticket = await Ticket.findOne({ tokenId: '900' });
      expect(ticket?.isUsed).toBe(false);
      expect(blockchainService.markUsedOnChain).not.toHaveBeenCalled();
    });

    it('should redeem the ticket, call markUsed on-chain, and log a SUCCESS transaction', async () => {
      await createTestTicket();
      (blockchainService.markUsedOnChain as jest.Mock).mockResolvedValue({
        txHash: '0xredeemTxHash',
        blockNumber: 555,
        alreadyUsed: false,
      });

      const result = await verifyTicketService(buildPayload(), adminScanner);

      expect(result.tokenId).toBe('900');
      expect(result.isUsed).toBe(true);
      expect(result.txHash).toBe('0xredeemTxHash');

      const ticket = await Ticket.findOne({ tokenId: '900' });
      expect(ticket?.isUsed).toBe(true);
      expect(ticket?.usedAt).toBeInstanceOf(Date);

      const tx = await Transaction.findOne({ txHash: '0xredeemTxHash' });
      expect(tx).toBeTruthy();
      expect(tx?.type).toBe('redeem');
      expect(tx?.status).toBe('SUCCESS');
    });

    it('refuses entry for a ticket already used on-chain and keeps it locked', async () => {
      await createTestTicket();
      (blockchainService.markUsedOnChain as jest.Mock).mockResolvedValue({
        txHash: '',
        blockNumber: 0,
        alreadyUsed: true,
      });

      await expect(verifyTicketService(buildPayload(), adminScanner)).rejects.toMatchObject({
        statusCode: 409,
        message: 'Ticket has already been used',
      });

      expect(await Transaction.countDocuments({ tokenId: '900' })).toBe(0);
      expect((await Ticket.findOne({ tokenId: '900' }))?.isUsed).toBe(true);
    });

    it('keeps the ticket locked when the redemption is sent but unconfirmed', async () => {
      await createTestTicket();
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation();
      (blockchainService.markUsedOnChain as jest.Mock).mockRejectedValue(new TxOutcomeUnknownError('0xredeemSent'));

      await expect(verifyTicketService(buildPayload(), adminScanner)).rejects.toMatchObject({ statusCode: 502 });

      expect(blockchainService.markUsedOnChain).toHaveBeenCalledTimes(1);
      expect((await Ticket.findOne({ tokenId: '900' }))?.isUsed).toBe(true);
      consoleSpy.mockRestore();
    });

    it('succeeds when the listener already recorded the redemption row', async () => {
      await createTestTicket();
      await Transaction.create({
        txHash: '0xredeemTxHash',
        type: 'redeem',
        tokenId: '900',
        fromWallet: buyerWallet,
        toWallet: ethers.ZeroAddress,
        price: 0,
        timestamp: new Date(),
        status: 'SUCCESS',
      });
      (blockchainService.markUsedOnChain as jest.Mock).mockResolvedValue({
        txHash: '0xredeemTxHash',
        blockNumber: 5,
        alreadyUsed: false,
      });

      await expect(verifyTicketService(buildPayload(), adminScanner)).resolves.toMatchObject({ isUsed: true });
      expect((await Ticket.findOne({ tokenId: '900' }))?.isUsed).toBe(true);
    });
  });

  describe('getTicketHistoryService', () => {
    it('throws 404 when the ticket does not exist', async () => {
      await Transaction.create({
        txHash: 'pending_mint_0',
        type: 'mint',
        tokenId: '0',
        fromWallet: ethers.ZeroAddress,
        toWallet: buyerWallet,
        price: 0.05,
        timestamp: new Date('2026-09-01T10:00:00.000Z'),
        status: 'PENDING_MINT',
      });

      await expect(getTicketHistoryService('0')).rejects.toMatchObject({
        message: 'Ticket not found',
        statusCode: 404,
      });

      await expect(getTicketHistoryService('999')).rejects.toMatchObject({
        message: 'Ticket not found',
        statusCode: 404,
      });
    });

    it('returns chronological SUCCESS transactions for the token and excludes non-SUCCESS rows', async () => {
      const event = await createTestEvent();
      await Ticket.create({
        tokenId: '42',
        eventId: event._id,
        ownerWallet: '0x3333333333333333333333333333333333333333',
        tokenURI: 'ipfs://QmMeta42',
        mintTxHash: '0xmint42',
        lastTransferTxHash: '0xresell42',
        blockNumber: 100,
        isUsed: true,
        usedAt: new Date('2026-09-04T12:00:00.000Z'),
      });

      await Transaction.create([
        {
          txHash: '0xredeem42',
          type: 'redeem',
          tokenId: '42',
          fromWallet: '0x3333333333333333333333333333333333333333',
          toWallet: ethers.ZeroAddress,
          price: 0,
          timestamp: new Date('2026-09-04T12:00:00.000Z'),
          status: 'SUCCESS',
        },
        {
          txHash: '0xmint42',
          type: 'mint',
          tokenId: '42',
          fromWallet: ethers.ZeroAddress,
          toWallet: '0x1111111111111111111111111111111111111111',
          price: 0.05,
          timestamp: new Date('2026-09-01T10:00:00.000Z'),
          status: 'SUCCESS',
        },
        {
          txHash: '0xresell42',
          type: 'resell',
          tokenId: '42',
          fromWallet: '0x2222222222222222222222222222222222222222',
          toWallet: '0x3333333333333333333333333333333333333333',
          price: 0.08,
          timestamp: new Date('2026-09-03T10:00:00.000Z'),
          status: 'SUCCESS',
        },
        {
          txHash: '0xtransfer42',
          type: 'transfer',
          tokenId: '42',
          fromWallet: '0x1111111111111111111111111111111111111111',
          toWallet: '0x2222222222222222222222222222222222222222',
          price: 0,
          timestamp: new Date('2026-09-02T10:00:00.000Z'),
          status: 'SUCCESS',
        },
        {
          txHash: '0xfailedRedeem42',
          type: 'redeem',
          tokenId: '42',
          fromWallet: '0x3333333333333333333333333333333333333333',
          toWallet: ethers.ZeroAddress,
          price: 0,
          timestamp: new Date('2026-09-03T15:00:00.000Z'),
          status: 'FAILED',
        },
        {
          txHash: '0xotherToken',
          type: 'mint',
          tokenId: '99',
          fromWallet: ethers.ZeroAddress,
          toWallet: buyerWallet,
          price: 0.05,
          timestamp: new Date('2026-09-01T09:00:00.000Z'),
          status: 'SUCCESS',
        },
      ]);

      const result = await getTicketHistoryService('42');

      expect(result.tokenId).toBe('42');
      expect(result.history).toHaveLength(4);
      expect(result.history.map((item) => item.type)).toEqual([
        'mint',
        'transfer',
        'resell',
        'redeem',
      ]);
      expect(result.history[0]).toEqual({
        txHash: '0xmint42',
        type: 'mint',
        fromWallet: ethers.ZeroAddress,
        toWallet: '0x1111111111111111111111111111111111111111',
        price: 0.05,
        timestamp: new Date('2026-09-01T10:00:00.000Z'),
      });
      expect(result.history[2]).toMatchObject({
        txHash: '0xresell42',
        price: 0.08,
      });
    });

    it('returns an empty history array when the ticket exists with no SUCCESS transactions', async () => {
      const event = await createTestEvent();
      await Ticket.create({
        tokenId: '43',
        eventId: event._id,
        ownerWallet: buyerWallet,
        tokenURI: 'ipfs://QmMeta43',
        mintTxHash: '0xmint43',
        blockNumber: 100,
      });

      const result = await getTicketHistoryService('43');
      expect(result).toEqual({ tokenId: '43', history: [] });
    });
  });
});
