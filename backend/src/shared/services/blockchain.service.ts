import { ethers } from 'ethers';
import { env } from '@/config/env';
import { createError } from '@/shared/utils/appError';
import { TxOutcomeUnknownError, isTxOutcomeUnknown } from './txOutcome';

export { TxOutcomeUnknownError, isTxOutcomeUnknown };

export const EVENT_TICKET_NFT_ABI = [
  'function createEvent(uint256 eventId, uint256 maxResalePrice, uint256 saleDeadline, uint256 totalSupply) external',
  'function mintTicket(address buyer, uint256 eventId, string calldata metadataURI) external returns (uint256)',
  'event TicketMinted(uint256 indexed tokenId, uint256 indexed eventId, address indexed owner, string tokenURI)',
  'event ListingCreated(uint256 indexed tokenId, address indexed seller, uint256 price)',
  'event ListingCancelled(uint256 indexed tokenId, address indexed seller)',
  'event ListingSold(uint256 indexed tokenId, address indexed seller, address indexed buyer, uint256 price)',
  'event TicketTransferred(uint256 indexed tokenId, address indexed from, address indexed to)',
  'event TicketUsed(uint256 indexed tokenId, uint256 indexed eventId)',
  'function ownerOf(uint256 tokenId) external view returns (address)',
  'function resaleListings(uint256 tokenId) external view returns (address seller, uint256 price, bool isActive)',
  'function markUsed(uint256 tokenId) external',
];

export async function withRetry<T>(
  operation: () => Promise<T>,
  maxRetries = 3,
  delayMs = 500,
): Promise<T> {
  let lastError: any;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, delayMs * attempt));
      }
    }
  }
  throw lastError;
}

export interface RegisterEventParams {
  onChainEventId: number;
  maxResalePrice: bigint;
  saleDeadline: number;
  totalCapacity: number;
}

export interface MintTicketParams {
  buyerWallet: string;
  onChainEventId: number;
  metadataURI: string;
}

const SEND_ATTEMPTS = 3;

// The node refused the transaction, so it can never be mined.
const REJECTION_CODES = new Set(['INSUFFICIENT_FUNDS', 'NONCE_EXPIRED', 'REPLACEMENT_UNDERPRICED']);

function errorText(error: any): string {
  return [error?.shortMessage, error?.message, error?.info?.error?.message]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

function isAlreadyKnown(error: unknown): boolean {
  return /already known|already imported|known transaction/.test(errorText(error));
}

/**
 * Hands out relayer nonces in order, so parallel requests never sign two
 * transactions with the same nonce (AUDIT-06).
 *
 * A nonce that was definitely not used (signing failed, node said "insufficient
 * funds") goes back to a free list and is handed out again first, so no gap is
 * left. After an outcome that may have consumed a nonce elsewhere, the counter is
 * re-read from the node, but only once no allocated nonce is still in flight, so
 * a nonce that is held in-process is never handed out twice.
 *
 * shortcut: the counter lives in this process. It only holds while one backend
 * instance sends from the relayer wallet; a second instance needs a shared nonce store.
 */
class RelayerNonceManager {
  private next: number | null = null;
  private free: number[] = [];
  private inFlight = 0;
  private stale = false;
  private queue: Promise<unknown> = Promise.resolve();

  allocate(signer: ethers.Signer): Promise<number> {
    const result = this.queue.then(async () => {
      if (this.next === null || (this.stale && this.inFlight === 0)) {
        this.next = await signer.getNonce('pending');
        this.free = [];
        this.stale = false;
      }
      this.inFlight++;
      if (this.free.length > 0) {
        this.free.sort((a, b) => a - b);
        return this.free.shift()!;
      }
      return this.next++;
    });
    this.queue = result.catch(() => undefined);
    return result;
  }

  /** The nonce was not used by any transaction: hand it out again. */
  releaseUnused(nonce: number): void {
    this.inFlight--;
    this.free.push(nonce);
  }

  /** A transaction with this nonce reached the node. */
  releaseUsed(): void {
    this.inFlight--;
  }

  /** The node's view may differ from ours (nonce taken elsewhere, or outcome unknown). */
  releaseAndResync(): void {
    this.inFlight--;
    this.stale = true;
  }

  /**
   * A broadcast transaction was never mined; it may have been dropped. Re-read the
   * node's pending nonce at the next quiet moment so a dropped nonce is filled.
   */
  requestResync(): void {
    this.stale = true;
  }
}

export class BlockchainService {
  private _contract?: ethers.Contract;
  private readonly nonces = new RelayerNonceManager();
  private readonly retryDelayMs: number;
  private readonly receiptPollMs: number;
  private readonly receiptTimeoutMs: number;

  constructor(
    customContract?: ethers.Contract,
    options: { retryDelayMs?: number; receiptPollMs?: number; receiptTimeoutMs?: number } = {},
  ) {
    if (customContract) {
      this._contract = customContract;
    }
    this.retryDelayMs = options.retryDelayMs ?? 500;
    this.receiptPollMs = options.receiptPollMs ?? 1_000;
    this.receiptTimeoutMs = options.receiptTimeoutMs ?? 60_000;
  }

  private get contract(): ethers.Contract {
    if (!this._contract) {
      const provider = new ethers.JsonRpcProvider(env.RPC_URL);
      const wallet = new ethers.Wallet(env.RELAYER_PRIVATE_KEY, provider);
      this._contract = new ethers.Contract(env.CONTRACT_ADDRESS, EVENT_TICKET_NFT_ABI, wallet);
    }
    return this._contract;
  }

  private get provider(): ethers.Provider {
    const runner = this.contract.runner as any;
    if (runner?.provider) return runner.provider;
    if (runner && typeof runner.getTransactionReceipt === 'function') return runner;
    return new ethers.JsonRpcProvider(env.RPC_URL);
  }

  private get contractAddress(): string {
    const target = (this.contract as any).target;
    return (typeof target === 'string' ? target : env.CONTRACT_ADDRESS).toLowerCase();
  }

  private sleep(attempt: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, this.retryDelayMs * attempt));
  }

  async getBlockNumber(): Promise<number> {
    return this.provider.getBlockNumber();
  }

  /**
   * Sends a relayer transaction and waits for it once (AUDIT-05).
   *
   * The transaction is signed once and only that signed copy is re-broadcast, so a
   * retry can never put a second mint on-chain. Building and signing is retried
   * freely (nothing has left the process yet); a broadcast the node clearly refused
   * is rebuilt with a fresh nonce; anything else that may have reached the network
   * ends in TxOutcomeUnknownError with the real hash.
   */
  private async sendContractTx(
    method: string,
    args: unknown[],
  ): Promise<{ txHash: string; receipt: ethers.TransactionReceipt }> {
    const signer = this.contract.runner as ethers.Signer;
    let txHash = '';

    for (let attempt = 1; ; attempt++) {
      let raw: string;
      let nonce: number;
      try {
        const unsigned = await this.contract.getFunction(method).populateTransaction(...args);
        // A revert surfaces here, before a nonce is taken.
        const gasLimit = await signer.estimateGas(unsigned);
        nonce = await this.nonces.allocate(signer);
        try {
          raw = await signer.signTransaction(
            await signer.populateTransaction({ ...unsigned, gasLimit, nonce }),
          );
        } catch (error) {
          this.nonces.releaseUnused(nonce);
          throw error;
        }
      } catch (error: any) {
        if (error?.code === 'CALL_EXCEPTION' || attempt >= SEND_ATTEMPTS) throw error;
        await this.sleep(attempt);
        continue;
      }

      txHash = ethers.keccak256(raw);
      const outcome = await this.broadcast(raw, txHash);
      if (outcome.status === 'sent') {
        this.nonces.releaseUsed();
        break;
      }
      if (outcome.status === 'unknown') {
        this.nonces.releaseAndResync();
        throw new TxOutcomeUnknownError(txHash, outcome.error);
      }
      if ((outcome.error as any)?.code === 'INSUFFICIENT_FUNDS') {
        this.nonces.releaseUnused(nonce);
      } else {
        // Nonce too low / underpriced: another transaction holds this nonce.
        this.nonces.releaseAndResync();
      }
      if (attempt >= SEND_ATTEMPTS) throw outcome.error;
      await this.sleep(attempt);
    }

    try {
      return { txHash, receipt: await this.waitForReceipt(txHash) };
    } catch (error) {
      this.nonces.requestResync();
      throw error;
    }
  }

  /**
   * Polls for the receipt instead of using provider.waitForTransaction, which waits
   * for the *next* block event and can hang on a chain that only mines on demand.
   * RPC errors while polling are retried until the deadline.
   */
  private async waitForReceipt(txHash: string): Promise<ethers.TransactionReceipt> {
    const deadline = Date.now() + this.receiptTimeoutMs;
    let lastError: unknown = new Error('Timed out waiting for the receipt');
    for (;;) {
      try {
        const receipt = await this.provider.getTransactionReceipt(txHash);
        if (receipt) return receipt;
      } catch (error) {
        lastError = error;
      }
      if (Date.now() >= deadline) throw new TxOutcomeUnknownError(txHash, lastError);
      await new Promise((resolve) => setTimeout(resolve, this.receiptPollMs));
    }
  }

  private async broadcast(
    raw: string,
    txHash: string,
  ): Promise<{ status: 'sent' | 'rejected' | 'unknown'; error?: unknown }> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= SEND_ATTEMPTS; attempt++) {
      try {
        await this.provider.broadcastTransaction(raw);
        return { status: 'sent' };
      } catch (error: any) {
        lastError = error;
        if (isAlreadyKnown(error) || (await this.isTxKnown(txHash))) return { status: 'sent' };
        // Only a first attempt's rejection is clean. After an ambiguous attempt,
        // "nonce too low" may mean that attempt was mined: never re-sign then.
        if (REJECTION_CODES.has(error?.code)) {
          return attempt === 1 ? { status: 'rejected', error } : { status: 'unknown', error };
        }
        if (attempt < SEND_ATTEMPTS) await this.sleep(attempt);
      }
    }
    return { status: 'unknown', error: lastError };
  }

  private async isTxKnown(txHash: string): Promise<boolean> {
    try {
      return Boolean(await this.provider.getTransaction(txHash));
    } catch {
      return false;
    }
  }

  /** Parsed logs of `eventName` emitted by our contract only (AUDIT-03). */
  private contractEvents(receipt: ethers.TransactionReceipt, eventName: string): ethers.Result[] {
    const found: ethers.Result[] = [];
    for (const log of receipt.logs ?? []) {
      if (log.address?.toLowerCase() !== this.contractAddress) continue;
      try {
        const parsed = this.contract.interface.parseLog({ topics: [...log.topics], data: log.data });
        if (parsed?.name === eventName) found.push(parsed.args);
      } catch {
        // Not an event of this contract's ABI.
      }
    }
    return found;
  }

  /**
   * Shared receipt check for the user-supplied resale tx hashes (AUDIT-16): the
   * tx must be mined and successful, and the event must come from our contract.
   * `match` returns a value for the matching event, or undefined to keep looking.
   */
  private async findContractEvent<T>(
    txHash: string,
    eventName: string,
    match: (args: ethers.Result) => T | undefined,
  ): Promise<{ result: T; blockNumber: number }> {
    const receipt = await this.provider.getTransactionReceipt(txHash);
    if (!receipt || receipt.status !== 1) {
      throw createError('Transaction failed or was not mined on-chain', 502);
    }
    for (const args of this.contractEvents(receipt, eventName)) {
      const result = match(args);
      if (result !== undefined) return { result, blockNumber: receipt.blockNumber };
    }
    throw createError(`${eventName} event not found or parameters do not match`, 502);
  }

  async registerEventOnChain(params: RegisterEventParams): Promise<{ txHash: string }> {
    const { txHash, receipt } = await this.sendContractTx('createEvent', [
      params.onChainEventId,
      params.maxResalePrice,
      params.saleDeadline,
      params.totalCapacity,
    ]);
    if (receipt.status !== 1) {
      throw createError('Failed to register event on-chain: transaction reverted', 500);
    }
    return { txHash };
  }

  async mintTicketOnChain(
    params: MintTicketParams,
  ): Promise<{ tokenId: string; txHash: string; blockNumber: number }> {
    const { txHash, receipt } = await this.sendContractTx('mintTicket', [
      params.buyerWallet,
      params.onChainEventId,
      params.metadataURI,
    ]);
    if (receipt.status !== 1) {
      throw createError('Transaction reverted on-chain', 500);
    }

    const [minted] = this.contractEvents(receipt, 'TicketMinted');
    if (!minted) {
      throw createError('TicketMinted event not found in transaction logs', 500);
    }

    return { tokenId: minted.tokenId.toString(), txHash, blockNumber: receipt.blockNumber };
  }

  async ownerOfOnChain(tokenId: string): Promise<string> {
    try {
      const owner: string = await this.contract.ownerOf(tokenId);
      return owner.toLowerCase();
    } catch {
      throw createError('Failed to query ticket owner on-chain', 502);
    }
  }

  async markUsedOnChain(
    tokenId: string,
  ): Promise<{ txHash: string; blockNumber: number; alreadyUsed: boolean }> {
    let sent: { txHash: string; receipt: ethers.TransactionReceipt };
    try {
      sent = await this.sendContractTx('markUsed', [tokenId]);
    } catch (error: any) {
      if (isTxOutcomeUnknown(error)) throw error;
      const reason = error?.reason ?? error?.shortMessage ?? error?.message ?? '';
      // A retry can legitimately land here if a prior attempt's transaction
      // actually confirmed after the caller had already timed out waiting for
      // it — the contract's own double-redemption guard is proof the
      // redemption already happened, not a new failure.
      if (typeof reason === 'string' && reason.includes('Ticket already used')) {
        return { txHash: '', blockNumber: 0, alreadyUsed: true };
      }
      throw createError('Failed to submit redemption transaction', 500);
    }

    if (sent.receipt.status !== 1) {
      throw createError('Transaction reverted on-chain', 500);
    }

    return { txHash: sent.txHash, blockNumber: sent.receipt.blockNumber, alreadyUsed: false };
  }

  async verifyListingCreatedOnChain(params: {
    txHash: string;
    tokenId: string;
    sellerWallet: string;
    expectedPriceWei: bigint;
  }): Promise<{ blockNumber: number }> {
    const seller = params.sellerWallet.trim().toLowerCase();
    const { blockNumber } = await this.findContractEvent(params.txHash, 'ListingCreated', (args) => {
      if (args.tokenId.toString() !== params.tokenId) return undefined;
      if ((args.seller as string).toLowerCase() !== seller) return undefined;
      if (BigInt(args.price) !== params.expectedPriceWei) {
        throw createError('On-chain listing price does not match specified price', 400);
      }
      return true;
    });
    return { blockNumber };
  }

  async verifyListingCancelledOnChain(params: {
    txHash: string;
    tokenId: string;
    sellerWallet: string;
  }): Promise<{ blockNumber: number }> {
    const seller = params.sellerWallet.trim().toLowerCase();
    const { blockNumber } = await this.findContractEvent(params.txHash, 'ListingCancelled', (args) =>
      args.tokenId.toString() === params.tokenId && (args.seller as string).toLowerCase() === seller
        ? true
        : undefined,
    );
    return { blockNumber };
  }

  async verifyListingSoldOnChain(params: {
    txHash: string;
    tokenId: string;
    buyerWallet: string;
  }): Promise<{ sellerWallet: string; priceWei: bigint; blockNumber: number }> {
    const buyer = params.buyerWallet.trim().toLowerCase();
    const { result, blockNumber } = await this.findContractEvent(params.txHash, 'ListingSold', (args) =>
      args.tokenId.toString() === params.tokenId && (args.buyer as string).toLowerCase() === buyer
        ? { sellerWallet: (args.seller as string).toLowerCase(), priceWei: BigInt(args.price) }
        : undefined,
    );
    return { ...result, blockNumber };
  }

  // All failures are 400: the txHash is buyer-supplied input.
  async verifyPaymentOnChain(params: {
    txHash: string;
    fromWallet: string;
    toWallet: string;
    minValueWei: bigint;
  }): Promise<void> {
    const tx = await this.provider.getTransaction(params.txHash);
    if (!tx) {
      throw createError('Payment transaction not found on-chain', 400);
    }

    const receipt = await this.provider.getTransactionReceipt(params.txHash);
    if (!receipt || receipt.status !== 1) {
      throw createError('Payment transaction failed or was not mined on-chain', 400);
    }

    if (tx.from.toLowerCase() !== params.fromWallet.toLowerCase()) {
      throw createError('Payment was not sent from the buyer wallet', 400);
    }
    if (tx.to?.toLowerCase() !== params.toWallet.toLowerCase()) {
      throw createError('Payment was not sent to the event payee', 400);
    }
    if (tx.value < params.minValueWei) {
      throw createError('Payment amount is less than the ticket price', 400);
    }
  }
}

export const blockchainService = new BlockchainService();
