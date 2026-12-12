import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resalePriceError, toEventView, toTicketView } from './views.ts';
import { ethToDecimalString, eventPhase, formatEth, ipfsToHttp, isRealTxHash, shortAddress, ticketState } from './format.ts';
import { classifyVerifyError } from './scan.ts';
import type { ApiEvent, ApiTicket } from './api/types.ts';

const NOW = Date.parse('2026-12-01T00:00:00Z');
const event: ApiEvent = {
  _id: 'e1',
  organizerId: 'o1',
  name: 'Fest',
  description: 'A festival',
  location: 'Jakarta',
  eventDate: '2026-12-20T12:00:00.000Z',
  ticketPrice: 0.1,
  maxResalePrice: 0.15,
  saleDeadline: '2026-12-19T12:00:00.000Z',
  totalCapacity: 200,
  remainingQuota: 150,
  posterCID: 'QmPoster',
  metadataCID: 'QmMeta',
  onChainEventId: 3,
  status: 'active',
};

test('toEventView maps API fields and derives sales numbers', () => {
  const v = toEventView({ ...event, payeeWallet: '0xpay' }, NOW);
  assert.equal(v.title, 'Fest');
  assert.equal(v.venue, 'Jakarta');
  assert.equal(v.sold, 50);
  assert.equal(v.soldPercent, 25);
  assert.equal(v.phase, 'ON_SALE');
  assert.equal(v.payeeWallet, '0xpay');
  assert.equal(v.posterUrl, 'https://gateway.pinata.cloud/ipfs/QmPoster');
  assert.equal(toEventView(event, NOW).payeeWallet, null);
});

test('eventPhase covers sold out, closed, ended and drafts', () => {
  assert.equal(eventPhase({ ...event, remainingQuota: 0 }, NOW), 'SOLD_OUT');
  assert.equal(eventPhase({ ...event, status: 'soldout' }, NOW), 'SOLD_OUT');
  assert.equal(eventPhase(event, Date.parse('2026-12-19T13:00:00Z')), 'SALES_CLOSED');
  assert.equal(eventPhase(event, Date.parse('2026-12-21T00:00:00Z')), 'ENDED');
  assert.equal(eventPhase({ ...event, status: 'draft' }, NOW), 'NOT_LIVE');
});

test('toTicketView reads the populated event and status', () => {
  const ticket: ApiTicket = {
    _id: 't',
    tokenId: '12',
    eventId: event,
    ownerWallet: '0xowner',
    tokenURI: 'ipfs://QmMeta',
    mintTxHash: '0xmint',
    lastTransferTxHash: '',
    blockNumber: 1,
    isUsed: false,
    usedAt: null,
    isListed: true,
    resalePrice: 0.12,
    listingTxHash: '0xlist',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  };
  const v = toTicketView(ticket);
  assert.equal(v.status, 'RESALE');
  assert.equal(v.eventTitle, 'Fest');
  assert.equal(v.maxResalePriceEth, 0.15);
  assert.equal(toTicketView({ ...ticket, eventId: null }).eventTitle, 'Unknown event');
});

test('ticketState: used wins over listed', () => {
  assert.equal(ticketState({ isUsed: true, isListed: true }), 'USED');
  assert.equal(ticketState({ isUsed: false, isListed: false }), 'ACTIVE');
});

test('resalePriceError enforces positive price and the cap', () => {
  assert.equal(resalePriceError(0.1, 0.15), null);
  assert.equal(resalePriceError(0.15, 0.15), null);
  assert.match(resalePriceError(0.2, 0.15)!, /cap/);
  assert.match(resalePriceError(0, 0.15)!, /above 0/);
  assert.match(resalePriceError(NaN, 0.15)!, /above 0/);
});

test('format helpers', () => {
  assert.equal(formatEth(0.1 + 0.2), '0.3');
  assert.equal(formatEth(null), '0');
  assert.equal(ethToDecimalString(0.0000001), '0.0000001');
  assert.equal(ethToDecimalString(0.1), '0.1');
  assert.equal(ethToDecimalString(0), '0');
  assert.equal(ipfsToHttp('ipfs://QmX', 'https://gw/ipfs/'), 'https://gw/ipfs/QmX');
  assert.equal(ipfsToHttp('https://x/y.png'), 'https://x/y.png');
  assert.equal(ipfsToHttp(''), '');
  assert.equal(shortAddress('0x1234567890abcdef1234567890abcdef12345678'), '0x1234…5678');
  assert.equal(isRealTxHash('0x' + 'a'.repeat(64)), true);
  assert.equal(isRealTxHash('pending_mint_0xabc'), false);
});

test('classifyVerifyError maps backend errors to scanner states', () => {
  assert.equal(classifyVerifyError(409, 'Ticket has already been used'), 'used');
  assert.equal(classifyVerifyError(401, 'QR code has expired'), 'expired');
  assert.equal(classifyVerifyError(401, 'Invalid signature'), 'invalid');
  assert.equal(classifyVerifyError(401, 'Nonce has already been used'), 'invalid');
});
