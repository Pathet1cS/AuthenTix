// Primary purchase flow (TASK-BE-15): check eligibility before any money moves,
// pay the organizer directly, then ask the backend to verify payment and mint.

import type { PurchaseEligibility, PurchaseResult } from './api/types.ts';

export type PurchaseStep = 'checking' | 'paying' | 'minting';

export interface PurchaseDeps {
  checkEligibility(eventId: string): Promise<PurchaseEligibility>;
  /** Sends `priceEth` from the buyer's wallet to `to`; resolves to the confirmed tx hash. */
  pay(to: string, priceEth: number): Promise<string>;
  purchase(body: { eventId: string; paymentTxHash?: string }): Promise<PurchaseResult>;
}

export class PurchaseBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PurchaseBlockedError';
  }
}

/** Thrown when payment went through but the mint call failed; carries the hash for support. */
export class PaidNotMintedError extends Error {
  readonly paymentTxHash: string;

  constructor(message: string, paymentTxHash: string) {
    super(message);
    this.name = 'PaidNotMintedError';
    this.paymentTxHash = paymentTxHash;
  }
}

export async function runPurchase(
  eventId: string,
  deps: PurchaseDeps,
  onStep: (step: PurchaseStep) => void = () => {},
): Promise<PurchaseResult & { paymentTxHash?: string }> {
  onStep('checking');
  const eligibility = await deps.checkEligibility(eventId);
  if (!eligibility.canPurchase) {
    throw new PurchaseBlockedError(eligibility.reason ?? 'This ticket cannot be purchased right now');
  }

  let paymentTxHash: string | undefined;
  if (eligibility.ticketPrice > 0) {
    if (!eligibility.payeeWallet) {
      throw new PurchaseBlockedError('Event organizer wallet not found');
    }
    onStep('paying');
    paymentTxHash = await deps.pay(eligibility.payeeWallet, eligibility.ticketPrice);
  }

  onStep('minting');
  try {
    const result = await deps.purchase({ eventId, paymentTxHash });
    return { ...result, paymentTxHash };
  } catch (err) {
    if (paymentTxHash) {
      const reason = err instanceof Error ? err.message : 'Mint failed';
      throw new PaidNotMintedError(reason, paymentTxHash);
    }
    throw err;
  }
}
