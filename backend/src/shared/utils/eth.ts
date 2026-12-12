import { ethers } from 'ethers';

/** Converts a numeric ETH amount to wei without tripping over scientific notation (e.g. 1e-7). */
export function ethToWei(eth: number): bigint {
  const str = String(eth);
  const decimal = /e/i.test(str) ? eth.toFixed(18).replace(/\.?0+$/, '') || '0' : str;
  return ethers.parseEther(decimal);
}
