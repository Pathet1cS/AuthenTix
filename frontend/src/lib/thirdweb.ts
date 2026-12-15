import { createThirdwebClient } from 'thirdweb';
import { defineChain, optimismSepolia } from 'thirdweb/chains';
import { inAppWallet } from 'thirdweb/wallets';

export const client = createThirdwebClient({
  clientId: process.env.NEXT_PUBLIC_THIRDWEB_CLIENT_ID!,
});

// NEXT_PUBLIC_LOCAL_RPC_URL points the app at a local Hardhat node (chain 31337) for testing.
const localRpc = process.env.NEXT_PUBLIC_LOCAL_RPC_URL;
export const chain = localRpc
  ? defineChain({
      id: 31337,
      rpc: localRpc,
      name: 'Hardhat Local',
      nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    })
  : optimismSepolia;

export const wallets = [inAppWallet({ auth: { options: ['email', 'google'] }, hidePrivateKeyExport: true })];
