# AuthenTix

Blockchain event ticketing: NFT tickets (ERC-721), wallet-signed dynamic entry QR codes, and price-capped resale.

| Folder | What it is |
| --- | --- |
| `contracts/` | `EventTicketNFT` Solidity contract and Hardhat project |
| `backend/` | Express + MongoDB API, relayer (mints tickets), blockchain event listener |
| `frontend/` | Next.js website, Thirdweb in-app wallet sign-in |

This guide runs everything **locally on a Hardhat test chain**, so no testnet ETH is needed. Only the Thirdweb and Pinata keys come from outside.

## 1. Prerequisites

- Node.js 20 or newer (24 is known to work) and npm (the chain runs in Docker, the app runs on your machine)
- Docker Desktop (running), used for MongoDB and the local chain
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

## 3. Fill in the backend keys

Create `backend/.env` from `backend/.env.example` and set only these three values (the script fills in everything else: JWT secret, relayer key, contract address, local chain URL):

```env
THIRDWEB_CLIENT_ID=<client id>
THIRDWEB_SECRET_KEY=<secret key>
PINATA_JWT=<pinata jwt>
```

If you skip this, the script creates the file for you and tells you which values are still missing. It also writes `frontend/.env.local` (copying the client ID).

## 4. Start everything with one command

```powershell
node scripts/local.mjs up
```

This will:
1. start MongoDB and a **local Hardhat chain** (both Docker containers; the first run builds the chain image, a few minutes),
2. on a fresh chain, deploy the contract with Hardhat account #0 as its first transaction (so the address is always `0x5FbDB2315678afecb367f032d93F642f64180aa3`) and clear Mongo's events, tickets and transactions so they match the empty chain (user accounts and roles are kept),
3. write the chain settings into the env files (`NEXT_PUBLIC_LOCAL_RPC_URL` switches the website from Optimism Sepolia to the local chain, id 31337),
4. run `npm install` on first use, then start the backend (port 3001) and website (port 3000), logging to `.local/`.

The first start can take several minutes on a slow disk. When it prints `Ready.`, open <http://localhost:3000> (it must be exactly `localhost:3000`, matching `AUTH_DOMAIN` and the Thirdweb allowed domain).

Other commands:

```powershell
node scripts/local.mjs status                 # what is running
node scripts/local.mjs down                   # stop website, backend, chain and Mongo (data is kept)
node scripts/local.mjs fund 0xYourWallet      # send 100 test ETH (optional 2nd argument: amount)
node scripts/local.mjs organizer 0xYourWallet # make a wallet an organizer
```

Stopping the chain wipes it. The next `up` redeploys the contract and resets Mongo's chain data for you.

The Docker services are `mongodb` (MongoDB 7), `chain` (Hardhat node, built from `contracts/Dockerfile`) and `backend` (an older compose service that is not used for local testing). The script runs the backend and website directly on your machine.

## 5. Test the flow

1. **Sign in.** Sign In, enter your email, type the code Thirdweb emails you. This creates your in-app wallet. The navbar shows its address.
2. **Give the wallet test ETH.** It starts with 0 ETH on the local chain. Copy the wallet address from the navbar, then run `node scripts/local.mjs fund 0xYourWallet`.
3. **Make the account an organizer.** New accounts are buyers. Run `node scripts/local.mjs organizer 0xYourWallet`, then sign out and in again on the site (or clear `authentix.jwt` from local storage) so the new role applies.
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
- **After stopping/restarting the chain**: just run `node scripts/local.mjs up` again. It redeploys the contract and clears the old events and tickets from Mongo.
- **Backend or website seems stuck on start**: look at `.local/backend.log` and `.local/frontend.log`. Slow disks can need a few minutes. If a port is already in use, stop the old process first.
- **Poster images do not load** (`NotSameOrigin` in the console): the Pinata public gateway blocks hotlinking. Event creation still works.
- **Env changes not applied**: run `node scripts/local.mjs up` again, which restarts the backend and website.
- The page text still says "Optimism Sepolia" even in local mode. That is only copy.

## Running on Optimism Sepolia instead

Do not use `scripts/local.mjs` for this (it forces the local chain settings). Edit the env files by hand and leave `NEXT_PUBLIC_LOCAL_RPC_URL` unset, deploy with `npm run deploy:sepolia` in `contracts/` (set `PRIVATE_KEY` in `contracts/.env`, funded from a faucet), use a funded relayer key and the deployed address in the backend, set `RPC_URL=https://sepolia.optimism.io`, and set `CONTRACT_DEPLOYMENT_BLOCK` to the deployment block.
