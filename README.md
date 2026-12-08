# AuthenTix

Blockchain event ticketing: NFT tickets (ERC-721), wallet-signed dynamic entry QR codes, and price-capped resale.

| Folder | What it is |
| --- | --- |
| `contracts/` | `EventTicketNFT` Solidity contract and Hardhat project |
| `backend/` | Express + MongoDB API, relayer (mints tickets), blockchain event listener |
| `frontend/` | Next.js website, Thirdweb in-app wallet sign-in |

This guide runs everything **locally on a Hardhat test chain**, so no testnet ETH is needed. Only the Thirdweb and Pinata keys come from outside.

## 1. Prerequisites

- Node.js 20 or newer (24 is known to work) and npm
- Docker Desktop (running), used for MongoDB
- Git
- A [Thirdweb](https://thirdweb.com/dashboard) account and a [Pinata](https://pinata.cloud) account (both free)
- An email inbox you can read (Thirdweb sends a login code there)

## 2. Get the keys

**Thirdweb** (one project provides both values):
1. Thirdweb dashboard, create or open a project.
2. Copy its **Client ID** and **Secret Key**. They **must come from the same project**, otherwise login fails with "Wallet is not a registered Thirdweb account".
3. In the project's settings, add `localhost:3000` to the allowed domains.

**Pinata:** API Keys, create a key with pinning rights and copy the **JWT**. Event creation uploads the poster and metadata to IPFS with it.

Never commit these. Every `.env` file below is gitignored (except `backend/.env.docker`, so do not put real keys in that one).

## 3. Install

```powershell
cd contracts; npm install; cd ..
cd backend; npm install; cd ..
cd frontend; npm install; cd ..
```

## 4. Start MongoDB

```powershell
docker compose up -d mongodb
```

## 5. Start the local chain and deploy the contract

In a terminal that stays open:

```powershell
cd contracts
npx hardhat node
```

In another terminal:

```powershell
cd contracts
npx hardhat run scripts/deploy.ts --network localhost
```

Note the printed `EventTicketNFT deployed successfully to: 0x...` address. On a fresh node it is `0x5FbDB2315678afecb367f032d93F642f64180aa3`. The deployer is Hardhat account #0, which also acts as the relayer. Restarting `hardhat node` wipes the chain: redeploy, and also clear the old MongoDB data (see Troubleshooting).

## 6. Configure the backend

Create `backend/.env` (copy `backend/.env.example`) with:

```env
PORT=3001
MONGO_URI=mongodb://localhost:27017/authentix
JWT_SECRET=<any random string of 32+ characters>
THIRDWEB_CLIENT_ID=<client id>
THIRDWEB_SECRET_KEY=<secret key>
PINATA_JWT=<pinata jwt>
PINATA_GATEWAY=
# Hardhat account #0 test key. It is public knowledge, local chain only. Never use it anywhere real.
RELAYER_PRIVATE_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
CONTRACT_ADDRESS=<address printed by the deploy>
RPC_URL=http://127.0.0.1:8545
AUTH_DOMAIN=localhost:3000
CONTRACT_DEPLOYMENT_BLOCK=0
```

Leave `WS_RPC_URL` out, the listener then polls over HTTP. Run the backend on the host, not in Docker (the compose `backend` service is not set up for the local chain):

```powershell
cd backend
npm run dev
```

You should see `MongoDB connected` and `API running on port 3001`.

## 7. Configure and start the website

Create `frontend/.env.local`:

```env
NEXT_PUBLIC_THIRDWEB_CLIENT_ID=<client id, same as the backend>
NEXT_PUBLIC_API_URL=http://localhost:3001
NEXT_PUBLIC_CONTRACT_ADDRESS=<address printed by the deploy>
# Presence of this switches the site from Optimism Sepolia to the local Hardhat chain (id 31337).
NEXT_PUBLIC_LOCAL_RPC_URL=http://127.0.0.1:8545
```

```powershell
cd frontend
npm run dev
```

Open <http://localhost:3000> (it must be exactly `localhost:3000`, matching `AUTH_DOMAIN` and the Thirdweb allowed domain). The first page load compiles for a while.

## 8. Test the flow

1. **Sign in.** Sign In, enter your email, type the code Thirdweb emails you. This creates your in-app wallet. The navbar shows its address.
2. **Give the wallet test ETH.** The wallet starts with 0 ETH on the local chain. In PowerShell, replace `<YOUR_WALLET>`:
   ```powershell
   cd backend
   node -e "const {ethers}=require('ethers');(async()=>{const p=new ethers.JsonRpcProvider('http://127.0.0.1:8545');const w=new ethers.Wallet('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',p);await (await w.sendTransaction({to:'<YOUR_WALLET>',value:ethers.parseEther('100')})).wait();console.log('funded')})()"
   ```
3. **Make the account an organizer.** New accounts are buyers; role is only changed in the database. With Mongo running:
   ```powershell
   docker exec authentix-mongodb mongosh authentix --eval "db.users.updateOne({walletAddress:'<your wallet, lowercase>'},{`$set:{role:'organizer'}})"
   ```
   Then clear `authentix.jwt` from the site's local storage (or sign out and in again) so the new role is picked up.
4. **Create an event** (Organizer Studio, Create Event): fill the form, pick a poster image, set price and capacity. It uploads to IPFS and registers on-chain.
5. **Buy a ticket.** Open the event, Buy Ticket, Pay & Mint Ticket. Your wallet pays the organizer, the relayer mints. The ticket shows under My Tickets.
6. **Resell.** On the ticket page, List Ticket for Resale (price at or below the cap). It appears on Resale Marketplace; you can Cancel Listing. Buying someone's listing needs a second account, so sign in with a second email in another browser profile.
7. **QR check-in.** On the ticket page, View Dynamic Entry QR (valid 30 seconds). As an organizer open Organizer Studio, Scanner. Scan with the camera, or paste the QR payload text into the "Paste QR payload" box and press Verify. A good scan shows ENTRY GRANTED and marks the ticket used on-chain.

## Tests

```powershell
cd contracts; npx hardhat test
cd backend; npm test
cd backend; npm run test:e2e     # spins up its own Hardhat node and in-memory Mongo
cd frontend; npm test
```

## Troubleshooting

- **"Wallet is not a registered Thirdweb account"**: client ID and secret key are from different Thirdweb projects.
- **Thirdweb says the domain is not allowed**: add `localhost:3000` to the project's allowed domains.
- **Backend exits on start with "Missing or invalid environment variables"**: a required value in `backend/.env` is missing.
- **Chain data looks wrong after restarting `hardhat node`**: the chain reset but MongoDB still has the old data. Drop it and redeploy: `docker exec authentix-mongodb mongosh authentix --eval "db.dropDatabase()"`, redeploy, update both env files, restart backend and frontend.
- **Poster images do not load** (`NotSameOrigin` in the console): the Pinata public gateway blocks hotlinking. Event creation still works.
- **Env changes not applied**: restart `npm run dev` (the backend watcher does not reload `.env`).
- The page text still says "Optimism Sepolia" even in local mode. That is only copy.

## Running on Optimism Sepolia instead

Leave `NEXT_PUBLIC_LOCAL_RPC_URL` unset, deploy with `npm run deploy:sepolia` in `contracts/` (set `PRIVATE_KEY` in `contracts/.env`, funded from a faucet), use a funded relayer key and the deployed address in the backend, set `RPC_URL=https://sepolia.optimism.io`, and set `CONTRACT_DEPLOYMENT_BLOCK` to the deployment block.
