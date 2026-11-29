# Put the Rupay DApp online (Vercel + Sepolia)

The live site runs the contracts on **Sepolia**, Ethereum's public test network, so anyone with the link can use it from a phone with no wallet. The Vercel build deploys and seeds the contracts by itself the first time. You provide **one secret** (and optionally a second); everything else is automatic.

## What you need to provide

| Variable | Required? | What it is | Where it comes from |
|---|---|---|---|
| `DEMO_MNEMONIC` | **Yes** | The 12-word recovery phrase of a **new wallet made only for this demo**. Its accounts become admin, compliance, treasury, five customers (Rufayl, Taha, Kanz, Harris, Mudaser, Rs 50,000,000 each) and eight shop tills (listed in people.js). The server uses it to deploy the contracts and to sign for the demo accounts. | You create it (step 1) |
| `SEPOLIA_RPC_URL` | Recommended | An HTTPS address for talking to Sepolia, from a provider account. Without it a free public endpoint is used, which can be slow or rate-limited. | Alchemy or Infura, free (step 3) |

Plus **about 0.05–0.1 Sepolia test ETH** sent to the new wallet's first account (step 2). Test ETH is free and has no value.

**Never** use a wallet that holds real money, and never paste the phrase into chat or commit it. It only ever goes into Vercel's environment variables.

## Step 1. Create a new demo wallet

Either way works:

- **MetaMask:** open the account menu → *Add wallet* → *Create a new wallet* (or install MetaMask in a separate browser profile), then *Settings → Security → Reveal Secret Recovery Phrase*. Copy the 12 words.
- **Command line** (in the `dapp` folder after `npm install`):
  ```bash
  node -e "console.log(require('ethers').Wallet.createRandom().mnemonic.phrase)"
  ```

## Step 2. Fund its first account with Sepolia test ETH

The first account (in MetaMask: *Account 1* of that wallet) pays for deploying the contracts and gives the demo accounts a little gas. Ask a faucet to send test ETH to that address, for example:

- Google Cloud Web3 faucet (Ethereum Sepolia)
- Alchemy Sepolia faucet
- Infura Sepolia faucet

Aim for about **0.05 to 0.1 Sepolia ETH** in total. If you add the mnemonic before funding, the live site shows the exact address to fund.

## Step 3 (recommended). Get a Sepolia RPC URL

Create a free account at Alchemy or Infura, create an app for **Ethereum Sepolia**, and copy its **HTTPS** URL (it looks like `https://eth-sepolia.g.alchemy.com/v2/...`).

## Step 4. Add the variables in Vercel

Vercel → project **rupay-dapp** → *Settings* → *Environment Variables*:

1. `DEMO_MNEMONIC` = the 12 words, separated by single spaces. Environment: **Production**. Tick **Sensitive**.
2. `SEPOLIA_RPC_URL` = the HTTPS URL. Environment: **Production**. Tick **Sensitive**.

## Step 5. Redeploy

Vercel → *Deployments* → the latest production deployment → *…* → **Redeploy**. The first build deploys the contracts and seeds the demo (shops, balances, gas), which takes a few minutes because each Sepolia transaction waits for a block. Later builds detect the existing contracts and change nothing.

Open the production URL on your iPhone, pick a demo account and pay. Share the link: everyone uses the same demo accounts. If someone leaves an account frozen or payments paused, the console has **Reset demo state**.

## How it works on the live site

- `scripts/ensure-network.js` (during the build): derives the demo accounts from `DEMO_MNEMONIC`; the contracts are the deployer's first two deployments, so their addresses are known in advance and are never deployed twice; it tops up roles, shops, balances and gas only when missing or low.
- `api/rpc.js`: read-only proxy to Sepolia, so the RPC URL never reaches the browser. Writing methods are refused.
- `api/relay.js`: signs for the demo accounts. Each account may call only what its role needs (customers: approve, pay, send, faucet; shops: create, cancel, refund requests; compliance: freeze; admin: pause, resume). Minting, roles, fees, limits and the shop registry are never relayed. Rate-limited per visitor.
- MetaMask still works for visitors with their own Sepolia ETH.

## Costs and limits

Everything is free: Vercel Hobby, a free RPC plan, and test ETH. Each demo transaction uses a tiny amount of the demo wallet's test ETH; the relayer tops up demo accounts from the deployer. If the deployer runs low after many demos, send it more test ETH; nothing needs redeploying.
