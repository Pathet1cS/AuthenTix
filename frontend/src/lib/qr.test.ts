import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSignedQrPayload, parseQrPayload, serializeQrPayload, QR_VALIDITY_SECONDS } from './qr.ts';

test('serializeQrPayload uses the backend key order and omits the signature', () => {
  const s = serializeQrPayload({ expiresAt: 10, nonce: 'n', walletAddress: '0xa', tokenId: '5' });
  assert.equal(s, '{"tokenId":"5","walletAddress":"0xa","nonce":"n","expiresAt":10}');
});

test('buildSignedQrPayload signs the serialized payload and expires in 30s', async () => {
  let signed = '';
  const account = {
    address: '0xabc',
    signMessage: async ({ message }: { message: string }) => {
      signed = message;
      return '0xsig';
    },
  };
  const p = await buildSignedQrPayload({ tokenId: '9', account, nowMs: 1_000_000, nonce: 'abc' });
  assert.deepEqual(p, {
    tokenId: '9',
    walletAddress: '0xabc',
    nonce: 'abc',
    expiresAt: 1000 + QR_VALIDITY_SECONDS,
    signature: '0xsig',
  });
  assert.equal(signed, serializeQrPayload(p));
});

test('parseQrPayload accepts a payload and rejects anything else', () => {
  const p = { tokenId: '1', walletAddress: '0xa', nonce: 'n', expiresAt: 5, signature: '0x00', extra: true };
  assert.deepEqual(parseQrPayload(JSON.stringify(p)), {
    tokenId: '1',
    walletAddress: '0xa',
    nonce: 'n',
    expiresAt: 5,
    signature: '0x00',
  });
  assert.equal(parseQrPayload('https://example.com'), null);
  assert.equal(parseQrPayload(JSON.stringify({ ...p, expiresAt: '5' })), null);
  assert.equal(parseQrPayload('null'), null);
});
