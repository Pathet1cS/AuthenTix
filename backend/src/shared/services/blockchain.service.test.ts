jest.mock('@/config/env', () => ({
  env: {
    RPC_URL: 'https://sepolia.optimism.io',
    CONTRACT_ADDRESS: '0x1111111111111111111111111111111111111111',
    RELAYER_PRIVATE_KEY: '0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  },
}));

import { withRetry, BlockchainService, blockchainService, TxOutcomeUnknownError } from './blockchain.service';
import { ethers } from 'ethers';

describe('Blockchain Service & withRetry', () => {
  describe('withRetry', () => {
    it('should resolve immediately if operation succeeds on first attempt', async () => {
      const mockFn = jest.fn().mockResolvedValue('success');
      const result = await withRetry(mockFn, 3, 10);
      expect(result).toBe('success');
      expect(mockFn).toHaveBeenCalledTimes(1);
    });

    it('should retry up to maxRetries times on failure and succeed if later attempt passes', async () => {
      const mockFn = jest
        .fn()
        .mockRejectedValueOnce(new Error('RPC timeout'))
        .mockRejectedValueOnce(new Error('Nonce too low'))
        .mockResolvedValue('recovered');

      const result = await withRetry(mockFn, 3, 10);
      expect(result).toBe('recovered');
      expect(mockFn).toHaveBeenCalledTimes(3);
    });

    it('should throw last error when all retries are exhausted', async () => {
      const mockFn = jest.fn().mockRejectedValue(new Error('Persistent RPC error'));
      await expect(withRetry(mockFn, 3, 10)).rejects.toThrow('Persistent RPC error');
      expect(mockFn).toHaveBeenCalledTimes(3);
    });
  });

  describe('BlockchainService contract calls', () => {
    const CONTRACT = '0x1111111111111111111111111111111111111111';
    const OTHER = '0x2222222222222222222222222222222222222222';
    let mockContract: any;
    let mockSigner: any;
    let mockProvider: any;
    let service: BlockchainService;

    // Each nonce signs to distinct raw bytes, so hashes show which signature was sent.
    const rawFor = (nonce: number) => '0x' + nonce.toString(16).padStart(8, '0');
    const hashFor = (nonce: number) => ethers.keccak256(rawFor(nonce));
    const callException = (reason: string) => Object.assign(new Error(reason), { code: 'CALL_EXCEPTION', reason });

    beforeEach(() => {
      mockProvider = {
        broadcastTransaction: jest.fn().mockResolvedValue({}),
        getTransaction: jest.fn().mockResolvedValue(null),
        getTransactionReceipt: jest.fn().mockResolvedValue({ status: 1, blockNumber: 999, logs: [] }),
      };
      mockSigner = {
        provider: mockProvider,
        estimateGas: jest.fn().mockResolvedValue(100000n),
        getNonce: jest.fn().mockResolvedValue(7),
        populateTransaction: jest.fn(async (tx: any) => tx),
        signTransaction: jest.fn(async (tx: any) => rawFor(tx.nonce)),
      };
      mockContract = {
        target: CONTRACT,
        runner: mockSigner,
        getFunction: jest.fn((name: string) => ({
          populateTransaction: jest.fn(async (...args: unknown[]) => ({ to: CONTRACT, data: name, args })),
        })),
        ownerOf: jest.fn(),
        interface: {
          parseLog: jest.fn(),
        },
      };

      service = new BlockchainService(mockContract, { retryDelayMs: 1, receiptPollMs: 1, receiptTimeoutMs: 20 });
    });

    const mintParams = {
      buyerWallet: '0x1234567890123456789012345678901234567890',
      onChainEventId: 1,
      metadataURI: 'ipfs://QmMetadata',
    };
    const ticketMintedLog = (tokenId: bigint) => ({
      name: 'TicketMinted',
      args: { tokenId, eventId: 1n, owner: mintParams.buyerWallet, tokenURI: mintParams.metadataURI },
    });

    it('registerEventOnChain sends createEvent and returns the signed tx hash', async () => {
      const res = await service.registerEventOnChain({
        onChainEventId: 1,
        maxResalePrice: ethers.parseEther('0.05'),
        saleDeadline: 1700000000,
        totalCapacity: 100,
      });

      expect(res.txHash).toBe(hashFor(7));
      expect(mockContract.getFunction).toHaveBeenCalledWith('createEvent');
      expect(mockProvider.broadcastTransaction).toHaveBeenCalledWith(rawFor(7));
      expect(mockProvider.getTransactionReceipt).toHaveBeenCalledWith(hashFor(7));
    });

    it('registerEventOnChain throws if the transaction reverts', async () => {
      mockProvider.getTransactionReceipt.mockResolvedValue({ status: 0 });
      await expect(
        service.registerEventOnChain({
          onChainEventId: 1,
          maxResalePrice: ethers.parseEther('0.05'),
          saleDeadline: 1700000000,
          totalCapacity: 100,
        }),
      ).rejects.toThrow('Failed to register event on-chain: transaction reverted');
    });

    it('mintTicketOnChain returns the tokenId from our contract\'s TicketMinted log only', async () => {
      mockProvider.getTransactionReceipt.mockResolvedValue({
        status: 1,
        blockNumber: 123456,
        logs: [
          { address: OTHER, topics: ['0xfake'], data: '0x' },
          { address: CONTRACT.toUpperCase().replace('0X', '0x'), topics: ['0xreal'], data: '0x' },
        ],
      });
      mockContract.interface.parseLog.mockImplementation(({ topics }: any) =>
        topics[0] === '0xfake' ? ticketMintedLog(999n) : ticketMintedLog(42n),
      );

      const res = await service.mintTicketOnChain(mintParams);

      expect(res).toEqual({ tokenId: '42', txHash: hashFor(7), blockNumber: 123456 });
      expect(mockContract.interface.parseLog).toHaveBeenCalledTimes(1);
    });

    it('mintTicketOnChain throws if the transaction reverts', async () => {
      mockProvider.getTransactionReceipt.mockResolvedValue({ status: 0, logs: [] });
      await expect(service.mintTicketOnChain(mintParams)).rejects.toThrow('Transaction reverted on-chain');
    });

    it('mintTicketOnChain throws if TicketMinted is not in the receipt', async () => {
      mockProvider.getTransactionReceipt.mockResolvedValue({
        status: 1,
        blockNumber: 1,
        logs: [{ address: CONTRACT, topics: ['0x'], data: '0x' }],
      });
      mockContract.interface.parseLog.mockReturnValue(null);
      await expect(service.mintTicketOnChain(mintParams)).rejects.toThrow(
        'TicketMinted event not found in transaction logs',
      );
    });

    describe('relayer send path (AUDIT-05)', () => {
      it('a failed receipt wait is reported with the real hash and never re-sent', async () => {
        mockProvider.getTransactionReceipt.mockRejectedValue(new Error('socket hang up'));

        const error = await service.mintTicketOnChain(mintParams).catch((e) => e);

        expect(error).toBeInstanceOf(TxOutcomeUnknownError);
        expect(error.txHash).toBe(hashFor(7));
        expect(mockSigner.signTransaction).toHaveBeenCalledTimes(1);
        expect(mockProvider.broadcastTransaction).toHaveBeenCalledTimes(1);
      });

      it('keeps polling through RPC errors until the receipt appears', async () => {
        mockProvider.getTransactionReceipt
          .mockRejectedValueOnce(new Error('socket hang up'))
          .mockResolvedValueOnce(null)
          .mockResolvedValue({ status: 1, blockNumber: 3, logs: [] });

        await expect(
          service.registerEventOnChain({ onChainEventId: 1, maxResalePrice: 1n, saleDeadline: 1, totalCapacity: 1 }),
        ).resolves.toEqual({ txHash: hashFor(7) });
        expect(mockProvider.getTransactionReceipt).toHaveBeenCalledTimes(3);
      });

      it('a receipt timeout is an unknown outcome too', async () => {
        mockProvider.getTransactionReceipt.mockResolvedValue(null);
        await expect(service.mintTicketOnChain(mintParams)).rejects.toBeInstanceOf(TxOutcomeUnknownError);
      });

      it('a broadcast network error re-sends the same signed bytes, not a new transaction', async () => {
        mockProvider.broadcastTransaction
          .mockRejectedValueOnce(Object.assign(new Error('timeout'), { code: 'TIMEOUT' }))
          .mockResolvedValueOnce({});
        mockProvider.getTransactionReceipt.mockResolvedValue({
          status: 1,
          blockNumber: 5,
          logs: [{ address: CONTRACT, topics: ['0x'], data: '0x' }],
        });
        mockContract.interface.parseLog.mockReturnValue(ticketMintedLog(1n));

        const res = await service.mintTicketOnChain(mintParams);

        expect(res.txHash).toBe(hashFor(7));
        expect(mockSigner.signTransaction).toHaveBeenCalledTimes(1);
        expect(mockProvider.broadcastTransaction).toHaveBeenNthCalledWith(2, rawFor(7));
      });

      it('"already known" from a re-broadcast counts as sent', async () => {
        mockProvider.broadcastTransaction.mockRejectedValueOnce(new Error('already known'));
        await service.registerEventOnChain({
          onChainEventId: 1,
          maxResalePrice: 1n,
          saleDeadline: 1,
          totalCapacity: 1,
        });
        expect(mockProvider.broadcastTransaction).toHaveBeenCalledTimes(1);
        expect(mockProvider.getTransactionReceipt).toHaveBeenCalledWith(hashFor(7));
      });

      it('repeated ambiguous broadcast errors end as unknown without signing again', async () => {
        mockProvider.broadcastTransaction.mockRejectedValue(Object.assign(new Error('bad gateway'), { code: 'SERVER_ERROR' }));

        const error = await service.mintTicketOnChain(mintParams).catch((e) => e);

        expect(error).toBeInstanceOf(TxOutcomeUnknownError);
        expect(error.txHash).toBe(hashFor(7));
        expect(mockSigner.signTransaction).toHaveBeenCalledTimes(1);
        expect(mockProvider.getTransactionReceipt).not.toHaveBeenCalled();
      });

      it('a clear node rejection is rebuilt with a fresh nonce from the node', async () => {
        mockProvider.broadcastTransaction
          .mockRejectedValueOnce(Object.assign(new Error('nonce too low'), { code: 'NONCE_EXPIRED' }))
          .mockResolvedValueOnce({});
        mockSigner.getNonce.mockResolvedValueOnce(7).mockResolvedValueOnce(9);

        await service.registerEventOnChain({ onChainEventId: 1, maxResalePrice: 1n, saleDeadline: 1, totalCapacity: 1 });

        expect(mockSigner.getNonce).toHaveBeenCalledTimes(2);
        expect(mockProvider.broadcastTransaction).toHaveBeenLastCalledWith(rawFor(9));
        expect(mockProvider.getTransactionReceipt).toHaveBeenCalledWith(hashFor(9));
      });

      it('"nonce too low" after an ambiguous attempt is unknown, never a re-sign', async () => {
        mockProvider.broadcastTransaction
          .mockRejectedValueOnce(Object.assign(new Error('timeout'), { code: 'TIMEOUT' }))
          .mockRejectedValueOnce(Object.assign(new Error('nonce too low'), { code: 'NONCE_EXPIRED' }));
        mockProvider.getTransaction.mockRejectedValue(new Error('rpc lagging'));

        const error = await service.mintTicketOnChain(mintParams).catch((e) => e);

        expect(error).toBeInstanceOf(TxOutcomeUnknownError);
        expect(mockSigner.signTransaction).toHaveBeenCalledTimes(1);
      });

      it('a revert in gas estimation is not retried and takes no nonce', async () => {
        mockSigner.estimateGas.mockRejectedValueOnce(callException('Event sold out'));

        await expect(service.mintTicketOnChain(mintParams)).rejects.toThrow('Event sold out');
        expect(mockSigner.estimateGas).toHaveBeenCalledTimes(1);
        expect(mockSigner.getNonce).not.toHaveBeenCalled();
      });
    });

    describe('relayer nonces (AUDIT-06)', () => {
      it('parallel sends get consecutive nonces from one node read', async () => {
        const params = { onChainEventId: 1, maxResalePrice: 1n, saleDeadline: 1, totalCapacity: 1 };
        const results = await Promise.all([
          service.registerEventOnChain(params),
          service.registerEventOnChain(params),
          service.registerEventOnChain(params),
        ]);

        expect(results.map((r) => r.txHash).sort()).toEqual([hashFor(7), hashFor(8), hashFor(9)].sort());
        expect(mockSigner.getNonce).toHaveBeenCalledTimes(1);
        expect(mockSigner.getNonce).toHaveBeenCalledWith('pending');
      });

      const params = { onChainEventId: 1, maxResalePrice: 1n, saleDeadline: 1, totalCapacity: 1 };

      it('a failed signing hands its nonce out again, so no gap is left', async () => {
        mockSigner.signTransaction.mockRejectedValueOnce(new Error('hsm unavailable'));

        await service.registerEventOnChain(params);
        await service.registerEventOnChain(params);

        expect(mockSigner.getNonce).toHaveBeenCalledTimes(1);
        expect(mockProvider.broadcastTransaction.mock.calls.map((c: any[]) => c[0])).toEqual([rawFor(7), rawFor(8)]);
      });

      it('re-reads the node nonce after a receipt timeout, so a dropped nonce is filled', async () => {
        // The first tx (nonce 7) is never mined; the node still reports 7 as next.
        mockProvider.getTransactionReceipt.mockImplementation(async (hash: string) =>
          hash === hashFor(7) && mockSigner.getNonce.mock.calls.length < 2 ? null : { status: 1, blockNumber: 1, logs: [] },
        );
        mockSigner.getNonce.mockResolvedValue(7);

        await expect(service.registerEventOnChain(params)).rejects.toBeInstanceOf(TxOutcomeUnknownError);
        await service.registerEventOnChain(params);

        expect(mockSigner.getNonce).toHaveBeenCalledTimes(2);
        expect(mockProvider.broadcastTransaction).toHaveBeenLastCalledWith(rawFor(7));
      });

      it('re-reads the node nonce after a clash only once nothing else is in flight', async () => {
        // A is rejected (nonce taken elsewhere) while B still holds nonce 8 unbroadcast.
        let releaseB!: () => void;
        const bHeld = new Promise<void>((resolve) => (releaseB = resolve));
        mockSigner.signTransaction.mockImplementation(async (tx: any) => {
          if (tx.nonce === 8) await bHeld;
          return rawFor(tx.nonce);
        });
        mockProvider.broadcastTransaction.mockImplementation(async (raw: string) => {
          if (raw === rawFor(7)) throw Object.assign(new Error('nonce too low'), { code: 'NONCE_EXPIRED' });
          return {};
        });
        mockSigner.getNonce.mockResolvedValueOnce(7).mockResolvedValueOnce(8);

        const a = service.registerEventOnChain(params).catch((e) => e);
        const b = service.registerEventOnChain(params);
        await new Promise((r) => setTimeout(r, 20));
        releaseB();
        await b;
        const aResult = await a;

        // A's retry did not reuse 8 (held by B) and resynced only after B finished.
        const sent = mockProvider.broadcastTransaction.mock.calls.map((c: any[]) => c[0]);
        expect(sent.filter((r: string) => r === rawFor(8))).toHaveLength(1);
        expect(aResult).toEqual({ txHash: expect.any(String) });
      });
    });

    describe('ownerOfOnChain', () => {
      it('should return the lowercased owner address', async () => {
        mockContract.ownerOf.mockResolvedValue('0x70997970C51812dc3A010C7d01b50e0d17dc79C8');

        const owner = await service.ownerOfOnChain('1');

        expect(owner).toBe('0x70997970c51812dc3a010c7d01b50e0d17dc79c8');
        expect(mockContract.ownerOf).toHaveBeenCalledWith('1');
      });

      it('should throw 502 when the RPC call fails', async () => {
        mockContract.ownerOf.mockRejectedValue(new Error('RPC error'));

        await expect(service.ownerOfOnChain('1')).rejects.toThrow(
          'Failed to query ticket owner on-chain',
        );
      });
    });

    describe('markUsedOnChain', () => {
      it('sends markUsed and returns txHash and blockNumber', async () => {
        const res = await service.markUsedOnChain('1');

        expect(res).toEqual({ txHash: hashFor(7), blockNumber: 999, alreadyUsed: false });
        expect(mockContract.getFunction).toHaveBeenCalledWith('markUsed');
      });

      it('should throw 500 if the transaction reverts', async () => {
        mockProvider.getTransactionReceipt.mockResolvedValue({ status: 0 });

        await expect(service.markUsedOnChain('1')).rejects.toThrow('Transaction reverted on-chain');
      });

      it('should treat an on-chain "Ticket already used" revert as idempotent success', async () => {
        mockSigner.estimateGas.mockRejectedValue(callException('Ticket already used'));

        const res = await service.markUsedOnChain('1');

        expect(res).toEqual({ txHash: '', blockNumber: 0, alreadyUsed: true });
      });

      it('should throw 500 for any other submission failure', async () => {
        mockSigner.estimateGas.mockRejectedValue(new Error('network error'));

        await expect(service.markUsedOnChain('1')).rejects.toThrow('Failed to submit redemption transaction');
      });

      it('passes an unknown outcome through with its hash', async () => {
        mockProvider.getTransactionReceipt.mockRejectedValue(new Error('timeout'));

        await expect(service.markUsedOnChain('1')).rejects.toBeInstanceOf(TxOutcomeUnknownError);
      });
    });

    it('should instantiate default BlockchainService instance without error', () => {
      expect(blockchainService).toBeInstanceOf(BlockchainService);
      const defaultService = new BlockchainService();
      expect(defaultService).toBeInstanceOf(BlockchainService);
    });

    describe('resale receipt verification methods', () => {
      let mockProvider: any;

      beforeEach(() => {
        mockProvider = {
          getTransactionReceipt: jest.fn(),
          getTransaction: jest.fn(),
        };
        mockContract.runner = { provider: mockProvider };
      });

      describe('verifyListingCreatedOnChain', () => {
        it('should successfully verify a valid ListingCreated transaction', async () => {
          mockProvider.getTransactionReceipt.mockResolvedValue({
            status: 1,
            blockNumber: 54321,
            logs: [{ address: CONTRACT, topics: ['0xtopic'], data: '0xdata' }],
          });

          mockContract.interface.parseLog.mockReturnValue({
            name: 'ListingCreated',
            args: {
              tokenId: BigInt(1),
              seller: '0x70997970c51812dc3a010c7d01b50e0d17dc79c8',
              price: ethers.parseEther('0.06'),
            },
          });

          const result = await service.verifyListingCreatedOnChain({
            txHash: '0xlistTx',
            tokenId: '1',
            sellerWallet: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
            expectedPriceWei: ethers.parseEther('0.06'),
          });

          expect(result.blockNumber).toBe(54321);
          expect(mockProvider.getTransactionReceipt).toHaveBeenCalledWith('0xlistTx');
        });

        it('should throw 502 if transaction was not mined or reverted', async () => {
          mockProvider.getTransactionReceipt.mockResolvedValue({ status: 0 });

          await expect(
            service.verifyListingCreatedOnChain({
              txHash: '0xrevertedTx',
              tokenId: '1',
              sellerWallet: '0x70997970c51812dc3a010c7d01b50e0d17dc79c8',
              expectedPriceWei: ethers.parseEther('0.06'),
            }),
          ).rejects.toThrow('Transaction failed or was not mined on-chain');
        });

        it('should throw 400 if listing price in log does not match expected price', async () => {
          mockProvider.getTransactionReceipt.mockResolvedValue({
            status: 1,
            blockNumber: 54321,
            logs: [{ address: CONTRACT, topics: ['0xtopic'], data: '0xdata' }],
          });

          mockContract.interface.parseLog.mockReturnValue({
            name: 'ListingCreated',
            args: {
              tokenId: BigInt(1),
              seller: '0x70997970c51812dc3a010c7d01b50e0d17dc79c8',
              price: ethers.parseEther('0.07'),
            },
          });

          await expect(
            service.verifyListingCreatedOnChain({
              txHash: '0xlistTx',
              tokenId: '1',
              sellerWallet: '0x70997970c51812dc3a010c7d01b50e0d17dc79c8',
              expectedPriceWei: ethers.parseEther('0.06'),
            }),
          ).rejects.toThrow('On-chain listing price does not match specified price');
        });

        it('should throw 502 if ListingCreated log not found for tokenId and seller', async () => {
          mockProvider.getTransactionReceipt.mockResolvedValue({
            status: 1,
            blockNumber: 54321,
            logs: [{ address: CONTRACT, topics: ['0xtopic'], data: '0xdata' }],
          });

          mockContract.interface.parseLog.mockReturnValue(null);

          await expect(
            service.verifyListingCreatedOnChain({
              txHash: '0xlistTx',
              tokenId: '1',
              sellerWallet: '0x70997970c51812dc3a010c7d01b50e0d17dc79c8',
              expectedPriceWei: ethers.parseEther('0.06'),
            }),
          ).rejects.toThrow('ListingCreated event not found or parameters do not match');
        });
      });

      describe('verifyListingCancelledOnChain', () => {
        it('should successfully verify a valid ListingCancelled transaction', async () => {
          mockProvider.getTransactionReceipt.mockResolvedValue({
            status: 1,
            blockNumber: 54322,
            logs: [{ address: CONTRACT, topics: ['0xtopic'], data: '0xdata' }],
          });

          mockContract.interface.parseLog.mockReturnValue({
            name: 'ListingCancelled',
            args: {
              tokenId: BigInt(1),
              seller: '0x70997970c51812dc3a010c7d01b50e0d17dc79c8',
            },
          });

          const result = await service.verifyListingCancelledOnChain({
            txHash: '0xcancelTx',
            tokenId: '1',
            sellerWallet: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
          });

          expect(result.blockNumber).toBe(54322);
        });

        it('should throw 502 if ListingCancelled event not found or seller mismatch', async () => {
          mockProvider.getTransactionReceipt.mockResolvedValue({
            status: 1,
            blockNumber: 54322,
            logs: [{ address: CONTRACT, topics: ['0xtopic'], data: '0xdata' }],
          });

          mockContract.interface.parseLog.mockReturnValue({
            name: 'ListingCancelled',
            args: {
              tokenId: BigInt(1),
              seller: '0xdifferentSeller',
            },
          });

          await expect(
            service.verifyListingCancelledOnChain({
              txHash: '0xcancelTx',
              tokenId: '1',
              sellerWallet: '0x70997970c51812dc3a010c7d01b50e0d17dc79c8',
            }),
          ).rejects.toThrow('ListingCancelled event not found or parameters do not match');
        });
      });

      describe('verifyListingSoldOnChain', () => {
        it('should successfully verify a valid ListingSold & TicketTransferred transaction', async () => {
          mockProvider.getTransactionReceipt.mockResolvedValue({
            status: 1,
            blockNumber: 54323,
            logs: [
              { address: CONTRACT, topics: ['0xtopic1'], data: '0xdata1' },
              { address: CONTRACT, topics: ['0xtopic2'], data: '0xdata2' },
            ],
          });

          mockContract.interface.parseLog
            .mockReturnValueOnce({
              name: 'ListingSold',
              args: {
                tokenId: BigInt(1),
                seller: '0x70997970c51812dc3a010c7d01b50e0d17dc79c8',
                buyer: '0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc',
                price: ethers.parseEther('0.06'),
              },
            })
            .mockReturnValueOnce({
              name: 'TicketTransferred',
              args: {
                tokenId: BigInt(1),
                from: '0x70997970c51812dc3a010c7d01b50e0d17dc79c8',
                to: '0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc',
              },
            });

          const result = await service.verifyListingSoldOnChain({
            txHash: '0xbuyTx',
            tokenId: '1',
            buyerWallet: '0x3C44CDDDB6A900FA2B585DD299E03D12FA4293BC',
          });

          expect(result.blockNumber).toBe(54323);
          expect(result.sellerWallet).toBe('0x70997970c51812dc3a010c7d01b50e0d17dc79c8');
          expect(result.priceWei).toBe(ethers.parseEther('0.06'));
        });

        it('should throw 502 if buyer does not match caller in ListingSold', async () => {
          mockProvider.getTransactionReceipt.mockResolvedValue({
            status: 1,
            blockNumber: 54323,
            logs: [{ address: CONTRACT, topics: ['0xtopic1'], data: '0xdata1' }],
          });

          mockContract.interface.parseLog.mockReturnValue({
            name: 'ListingSold',
            args: {
              tokenId: BigInt(1),
              seller: '0x70997970c51812dc3a010c7d01b50e0d17dc79c8',
              buyer: '0xdifferentBuyer',
              price: ethers.parseEther('0.06'),
            },
          });

          await expect(
            service.verifyListingSoldOnChain({
              txHash: '0xbuyTx',
              tokenId: '1',
              buyerWallet: '0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc',
            }),
          ).rejects.toThrow('ListingSold event not found or parameters do not match');
        });
      });


      describe('logs from other contracts (AUDIT-03)', () => {
        it('ignores a matching ListingSold emitted by another contract', async () => {
          mockProvider.getTransactionReceipt.mockResolvedValue({
            status: 1,
            blockNumber: 1,
            logs: [{ address: OTHER, topics: ['0xtopic1'], data: '0xdata1' }],
          });
          mockContract.interface.parseLog.mockReturnValue({
            name: 'ListingSold',
            args: {
              tokenId: BigInt(1),
              seller: '0x70997970c51812dc3a010c7d01b50e0d17dc79c8',
              buyer: '0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc',
              price: ethers.parseEther('0.06'),
            },
          });

          await expect(
            service.verifyListingSoldOnChain({
              txHash: '0xfakeTx',
              tokenId: '1',
              buyerWallet: '0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc',
            }),
          ).rejects.toMatchObject({ statusCode: 502 });
          expect(mockContract.interface.parseLog).not.toHaveBeenCalled();
        });

        it('ignores ListingCreated and ListingCancelled from another contract', async () => {
          mockProvider.getTransactionReceipt.mockResolvedValue({
            status: 1,
            blockNumber: 1,
            logs: [{ address: OTHER, topics: ['0xtopic'], data: '0xdata' }],
          });
          mockContract.interface.parseLog.mockReturnValue({
            name: 'ListingCreated',
            args: { tokenId: 1n, seller: '0x70997970c51812dc3a010c7d01b50e0d17dc79c8', price: 1n },
          });
          await expect(
            service.verifyListingCreatedOnChain({
              txHash: '0x1',
              tokenId: '1',
              sellerWallet: '0x70997970c51812dc3a010c7d01b50e0d17dc79c8',
              expectedPriceWei: 1n,
            }),
          ).rejects.toMatchObject({ statusCode: 502 });
          await expect(
            service.verifyListingCancelledOnChain({
              txHash: '0x1',
              tokenId: '1',
              sellerWallet: '0x70997970c51812dc3a010c7d01b50e0d17dc79c8',
            }),
          ).rejects.toMatchObject({ statusCode: 502 });
        });
      });

      describe('verifyPaymentOnChain', () => {
        const BUYER = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
        const PAYEE = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
        const params = {
          txHash: '0xpayTx',
          fromWallet: BUYER.toLowerCase(),
          toWallet: PAYEE.toLowerCase(),
          minValueWei: ethers.parseEther('0.1'),
        };

        beforeEach(() => {
          mockProvider.getTransaction.mockResolvedValue({ from: BUYER, to: PAYEE, value: 100000000000000000n });
          mockProvider.getTransactionReceipt.mockResolvedValue({ status: 1 });
        });

        it('accepts value exactly equal', async () => {
          await expect(service.verifyPaymentOnChain(params)).resolves.toBeUndefined();
          expect(mockProvider.getTransaction).toHaveBeenCalledWith('0xpayTx');
        });

        it('accepts overpayment', async () => {
          mockProvider.getTransaction.mockResolvedValue({ from: BUYER, to: PAYEE, value: 2n * 10n ** 17n });
          await expect(service.verifyPaymentOnChain(params)).resolves.toBeUndefined();
        });

        it('rejects unknown tx', async () => {
          mockProvider.getTransaction.mockResolvedValue(null);
          await expect(service.verifyPaymentOnChain(params)).rejects.toMatchObject({ statusCode: 400 });
        });

        it('rejects pending tx', async () => {
          mockProvider.getTransactionReceipt.mockResolvedValue(null);
          await expect(service.verifyPaymentOnChain(params)).rejects.toMatchObject({ statusCode: 400 });
        });

        it('rejects reverted tx', async () => {
          mockProvider.getTransactionReceipt.mockResolvedValue({ status: 0 });
          await expect(service.verifyPaymentOnChain(params)).rejects.toMatchObject({ statusCode: 400 });
        });

        it('rejects wrong sender', async () => {
          await expect(
            service.verifyPaymentOnChain({ ...params, fromWallet: '0x1111111111111111111111111111111111111111' }),
          ).rejects.toMatchObject({ statusCode: 400 });
        });

        it('rejects wrong payee', async () => {
          await expect(
            service.verifyPaymentOnChain({ ...params, toWallet: '0x1111111111111111111111111111111111111111' }),
          ).rejects.toMatchObject({ statusCode: 400 });
        });

        it('rejects to: null', async () => {
          mockProvider.getTransaction.mockResolvedValue({ from: BUYER, to: null, value: 100000000000000000n });
          await expect(service.verifyPaymentOnChain(params)).rejects.toMatchObject({ statusCode: 400 });
        });

        it('rejects underpayment', async () => {
          mockProvider.getTransaction.mockResolvedValue({ from: BUYER, to: PAYEE, value: ethers.parseEther('0.09') });
          await expect(service.verifyPaymentOnChain(params)).rejects.toMatchObject({ statusCode: 400 });
        });
      });
    });
  });
});
