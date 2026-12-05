// Dynamic entry QR (FR-07). The buyer's wallet signs the payload; the gate
// scanner posts it to POST /api/tickets/verify.

export const QR_VALIDITY_SECONDS = 30;

export interface QrPayload {
  tokenId: string;
  walletAddress: string;
  nonce: string;
  /** Unix seconds. */
  expiresAt: number;
  signature: string;
}

export type UnsignedQrPayload = Omit<QrPayload, 'signature'>;

/**
 * The exact string the wallet signs. Must match the backend's
 * `serializeQrPayload`: fixed key order, no signature.
 */
export function serializeQrPayload(p: UnsignedQrPayload): string {
  return JSON.stringify({
    tokenId: p.tokenId,
    walletAddress: p.walletAddress,
    nonce: p.nonce,
    expiresAt: p.expiresAt,
  });
}

export async function buildSignedQrPayload(args: {
  tokenId: string;
  account: { address: string; signMessage(o: { message: string }): Promise<string> };
  nowMs?: number;
  nonce?: string;
}): Promise<QrPayload> {
  const unsigned: UnsignedQrPayload = {
    tokenId: args.tokenId,
    walletAddress: args.account.address,
    nonce: args.nonce ?? crypto.randomUUID(),
    expiresAt: Math.floor((args.nowMs ?? Date.now()) / 1000) + QR_VALIDITY_SECONDS,
  };
  const signature = await args.account.signMessage({ message: serializeQrPayload(unsigned) });
  return { ...unsigned, signature };
}

/** Parses scanned QR text; null when it is not an AuthenTix entry payload. */
export function parseQrPayload(text: string): QrPayload | null {
  try {
    const v = JSON.parse(text);
    if (
      v &&
      typeof v.tokenId === 'string' &&
      typeof v.walletAddress === 'string' &&
      typeof v.nonce === 'string' &&
      typeof v.expiresAt === 'number' &&
      typeof v.signature === 'string'
    ) {
      return {
        tokenId: v.tokenId,
        walletAddress: v.walletAddress,
        nonce: v.nonce,
        expiresAt: v.expiresAt,
        signature: v.signature,
      };
    }
  } catch {
    // not JSON
  }
  return null;
}
