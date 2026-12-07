import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PaidNotMintedError, PurchaseBlockedError, runPurchase, type PurchaseDeps } from './purchase.ts';
import type { PurchaseEligibility } from './api/types.ts';

const eligible: PurchaseEligibility = {
  eventId: 'e1',
  held: 1,
  maxPerWallet: 4,
  canPurchase: true,
  reason: null,
  ticketPrice: 0.1,
  payeeWallet: '0xorganizer',
};

function deps(overrides: Partial<PurchaseDeps> = {}, calls: string[] = []): PurchaseDeps {
  return {
    checkEligibility: async () => {
      calls.push('check');
      return eligible;
    },
    pay: async (to, price) => {
      calls.push(`pay:${to}:${price}`);
      return '0xpay';
    },
    purchase: async (body) => {
      calls.push(`purchase:${body.eventId}:${body.paymentTxHash ?? '-'}`);
      return { tokenId: '42', txHash: '0xmint' };
    },
    ...overrides,
  };
}

test('checks the limit, pays the organizer, then calls purchase with the payment hash', async () => {
  const calls: string[] = [];
  const steps: string[] = [];
  const result = await runPurchase('e1', deps({}, calls), (s) => steps.push(s));
  assert.deepEqual(calls, ['check', 'pay:0xorganizer:0.1', 'purchase:e1:0xpay']);
  assert.deepEqual(steps, ['checking', 'paying', 'minting']);
  assert.deepEqual(result, { tokenId: '42', txHash: '0xmint', paymentTxHash: '0xpay' });
});

test('never pays when the wallet is at the 4-ticket limit', async () => {
  const calls: string[] = [];
  const blocked = deps(
    {
      checkEligibility: async () => ({
        ...eligible,
        held: 4,
        canPurchase: false,
        reason: 'Ticket limit reached: at most 4 tickets per wallet for this event',
      }),
    },
    calls,
  );
  await assert.rejects(runPurchase('e1', blocked), (err: unknown) => {
    assert.ok(err instanceof PurchaseBlockedError);
    assert.match(err.message, /Ticket limit reached/);
    return true;
  });
  assert.deepEqual(calls, []);
});

test('free events skip payment', async () => {
  const calls: string[] = [];
  const free = deps(
    { checkEligibility: async () => ({ ...eligible, ticketPrice: 0, payeeWallet: null }) },
    calls,
  );
  const steps: string[] = [];
  await runPurchase('e1', free, (s) => steps.push(s));
  assert.deepEqual(calls, ['purchase:e1:-']);
  assert.deepEqual(steps, ['checking', 'minting']);
});

test('a paid event without a payee is blocked before payment', async () => {
  const calls: string[] = [];
  const d = deps({ checkEligibility: async () => ({ ...eligible, payeeWallet: null }) }, calls);
  await assert.rejects(runPurchase('e1', d), PurchaseBlockedError);
  assert.deepEqual(calls, []);
});

test('a mint failure after payment reports the payment hash', async () => {
  const d = deps({
    purchase: async () => {
      throw new Error('Event is sold out');
    },
  });
  await assert.rejects(runPurchase('e1', d), (err: unknown) => {
    assert.ok(err instanceof PaidNotMintedError);
    assert.equal(err.paymentTxHash, '0xpay');
    assert.equal(err.message, 'Event is sold out');
    return true;
  });
});

test('a failed payment never calls purchase', async () => {
  const calls: string[] = [];
  const d = deps(
    {
      pay: async () => {
        throw new Error('User rejected');
      },
    },
    calls,
  );
  await assert.rejects(runPurchase('e1', d), /User rejected/);
  assert.ok(!calls.some((c) => c.startsWith('purchase')));
});
