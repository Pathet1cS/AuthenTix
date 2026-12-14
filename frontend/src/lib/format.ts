// Display helpers shared by pages. Pure, so they run under `node --test`.

export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

export function ipfsGatewayBase(): string {
  return (process.env.NEXT_PUBLIC_IPFS_GATEWAY ?? 'https://gateway.pinata.cloud/ipfs/').replace(/\/?$/, '/');
}

/** `Qm…`, `ipfs://Qm…` or a full URL to a browser-loadable URL; '' when empty. */
export function ipfsToHttp(cidOrUri: string | null | undefined, gateway = ipfsGatewayBase()): string {
  if (!cidOrUri) return '';
  if (/^https?:\/\//i.test(cidOrUri)) return cidOrUri;
  return gateway + cidOrUri.replace(/^ipfs:\/\//i, '').replace(/^ipfs\//i, '');
}

export function shortAddress(addr: string | null | undefined, head = 6, tail = 4): string {
  if (!addr) return '';
  return addr.length <= head + tail + 3 ? addr : `${addr.slice(0, head)}…${addr.slice(-tail)}`;
}

/** Trims float noise (0.1 + 0.2) without forcing a fixed number of decimals. */
export function formatEth(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '0';
  return String(Number(value.toFixed(6)));
}

/** Fixed decimal string for wei conversion so tiny ETH values (e.g. 1e-7) never use scientific notation. */
export function ethToDecimalString(eth: number): string {
  const str = String(eth);
  return /e/i.test(str) ? eth.toFixed(18).replace(/\.?0+$/, '') || '0' : str;
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });
}

export function formatDateTime(iso: string | null | undefined): string {
  const date = formatDate(iso);
  return date ? `${date}, ${formatTime(iso)}` : '';
}

export function explorerTxUrl(txHash: string): string {
  return `https://sepolia-optimism.etherscan.io/tx/${txHash}`;
}

export function isRealTxHash(txHash: string | null | undefined): txHash is string {
  return typeof txHash === 'string' && /^0x[0-9a-fA-F]{64}$/.test(txHash);
}

export type TicketState = 'ACTIVE' | 'RESALE' | 'USED';

export function ticketState(t: { isUsed: boolean; isListed: boolean }): TicketState {
  if (t.isUsed) return 'USED';
  if (t.isListed) return 'RESALE';
  return 'ACTIVE';
}

export type EventPhase = 'ON_SALE' | 'SOLD_OUT' | 'SALES_CLOSED' | 'ENDED' | 'NOT_LIVE';

export function eventPhase(
  e: { status: string; remainingQuota: number; saleDeadline: string; eventDate: string },
  nowMs = Date.now(),
): EventPhase {
  if (e.status === 'ended' || new Date(e.eventDate).getTime() < nowMs) return 'ENDED';
  if (e.status === 'soldout' || e.remainingQuota <= 0) return 'SOLD_OUT';
  if (e.status !== 'active') return 'NOT_LIVE';
  if (new Date(e.saleDeadline).getTime() < nowMs) return 'SALES_CLOSED';
  return 'ON_SALE';
}

export function errorMessage(err: unknown, fallback = 'Something went wrong'): string {
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}
