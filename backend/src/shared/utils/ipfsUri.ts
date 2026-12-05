// Kept apart from ipfs.ts so callers that only build URIs do not load the Pinata client.
export function toIpfsUri(cid: string): string {
  return `ipfs://${cid}`;
}
