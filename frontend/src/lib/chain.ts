// On-chain actions the buyer's own wallet signs: primary payment and the
// resale listing calls on EventTicketNFT. The backend verifies each tx hash.

import { getContract, prepareContractCall, prepareTransaction, sendAndConfirmTransaction, toWei } from 'thirdweb';
import type { Account } from 'thirdweb/wallets';
import { chain, client } from './thirdweb';
import { ethToDecimalString } from './format';

export const CONTRACT_ADDRESS = process.env.NEXT_PUBLIC_CONTRACT_ADDRESS ?? '';

function ticketContract() {
  if (!/^0x[0-9a-fA-F]{40}$/.test(CONTRACT_ADDRESS)) {
    throw new Error('NEXT_PUBLIC_CONTRACT_ADDRESS is not configured');
  }
  return getContract({ client, chain, address: CONTRACT_ADDRESS });
}

// Fixed decimal string, not String(eth), so tiny values like 1e-7 convert cleanly.
const wei = (eth: number) => toWei(ethToDecimalString(eth));

async function sendAndCheck(
  account: Account,
  transaction: Parameters<typeof sendAndConfirmTransaction>[0]['transaction'],
): Promise<string> {
  const receipt = await sendAndConfirmTransaction({ account, transaction });
  if (receipt.status !== 'success') {
    throw new Error(`Transaction reverted (${receipt.transactionHash})`);
  }
  return receipt.transactionHash;
}

/** Pays the event organizer for a primary ticket. Returns the confirmed tx hash. */
export function sendPayment(account: Account, to: string, priceEth: number): Promise<string> {
  return sendAndCheck(account, prepareTransaction({ client, chain, to, value: wei(priceEth) }));
}

export function createListingOnChain(account: Account, tokenId: string, priceEth: number) {
  return sendAndCheck(
    account,
    prepareContractCall({
      contract: ticketContract(),
      method: 'function createListing(uint256 tokenId, uint256 price)',
      params: [BigInt(tokenId), wei(priceEth)],
    }),
  );
}

export function cancelListingOnChain(account: Account, tokenId: string) {
  return sendAndCheck(
    account,
    prepareContractCall({
      contract: ticketContract(),
      method: 'function cancelListing(uint256 tokenId)',
      params: [BigInt(tokenId)],
    }),
  );
}

export function buyResoldTicketOnChain(account: Account, tokenId: string, priceEth: number) {
  return sendAndCheck(
    account,
    prepareContractCall({
      contract: ticketContract(),
      method: 'function buyResoldTicket(uint256 tokenId) payable',
      params: [BigInt(tokenId)],
      value: wei(priceEth),
    }),
  );
}
