# Rupay DApp: "Dedo mujhay!" on Ethereum

A FinTech DApp built with **Hardhat**, **Solidity smart contracts** and **React**: on-chain shop payments. A shop creates a payment request (shown as a QR code), the customer pays it **once** with a test rupee token, and the till shows **PAID** when the chain confirms it. Shops can refund, Compliance can freeze an address, and the admin can pause everything.

It is the blockchain version of the Rupay Enterprise Information System (the rest of this repository; see `../BLOCKCHAIN_PROJECT_HANDOFF.md`). In the EIS a PostgreSQL ledger is the system of record; **here the smart contracts are the system of record**, and every screen reads its data from the chain.

> **Academic project.** Built for the blockchain project of CS3017 (Fall 2026) by Rufayl Waseem, Taha Ali, Harris Safi, Kanz ur Rehman, Mudaser Waleed and Ateeq Riaz. Not affiliated with any bank, payment provider or shop named in the demo data.
>
> **Test only.** `tPKR` is a worthless test token on a local chain or the Sepolia test network. It is not money, cannot be bought or redeemed, and no real funds are involved. The demo accounts use Hardhat's **public test keys**: never send real funds to them.

---

## 1. What it does

| Who | Can do | Contract function |
|---|---|---|
| Customer | Get test tokens from the faucet | `RupayToken.faucet()` (once a day) |
| Customer | Pay a shop's request, exactly once | `RupayPayments.pay(id)` |
| Customer | Send money to anyone, with a memo | `RupayPayments.sendMoney(to, amount, memo)` |
| Shop | Create a payment request (QR), cancel it | `createPaymentRequest(amount, orderRef, ttl)`, `cancelPaymentRequest(id)` |
| Shop | Refund a paid request (linked to the original) | `refund(id, reason)` |
| Compliance | Freeze or unfreeze an address, with a reason | `setFrozen(account, frozen, reason)` |
| Admin | Register shops, set fee and limit, pause and resume | `registerMerchant`, `setFee`, `setMaxPaymentAmount`, `pause`, `unpause` |

**Live demo:** deployed on Vercel against the Sepolia test network. To set it up (one secret, about 0.05 Sepolia ETH) see [DEPLOY.md](DEPLOY.md).

## 2. Architecture

```
 React app (Vite, TypeScript)           Wallet: demo accounts or MetaMask
   /           sign in                          │ signs transactions
   /wallet     customer: pay, send, history     ▼
   /till       shop: create request, QR, PAID, refunds      ethers v6 ──► JSON-RPC ──► Hardhat local chain (31337)
   /console    admin & compliance: controls, ledger, reconciliation                     │
                                                                                         ├─ RupayToken (ERC-20, 2 decimals)
                                                                                         └─ RupayPayments (requests, pay once,
                                                                                            refunds, fee, freeze, pause, events)
```

- **System of record:** the two contracts. Every change emits an event (`PaymentRequestCreated`, `PaymentSettled`, `PaymentRefunded`, `MoneySent`, `AddressFrozen`, `Paused`, …). History, the till's PAID screen, and the console's ledger are all rebuilt from those events.
- **Confirmations:** a payment shows "in block N" and becomes **confirmed at 3 blocks**. The local node mines a block every 2 seconds, so the count moves during the demo.
- **Reconciliation (console):** totals rebuilt from events are compared with what the contracts hold: the treasury balance equals the fees in `PaymentSettled` events; every request paid at most once; paid/refunded request states match the events; every refund links to a settled payment.

## 3. Smart contracts (`contracts/`)

**`RupayToken.sol`:** ERC-20 "Rupay Test Rupee" (`tPKR`), **2 decimals** (1 tPKR = 100 units, like rupees and paisa). `faucet()` gives 10,000 tPKR once a day per address. `MINTER_ROLE` can mint (used by the seed script).

**`RupayPayments.sol`:** built on OpenZeppelin `AccessControl`, `Pausable`, `ReentrancyGuard` and `SafeERC20`.

| Design point | How |
|---|---|
| Pay once (no double charge) | A request moves `Open → Paid` in the same call that moves tokens; a second `pay` reverts with `RequestNotOpen` |
| Fee | `feeBps` (default 0.5%, capped at 2%): the shop gets amount − fee, the treasury gets the fee |
| Refund linked to the original | `refund(id)` only by that shop, only when `Paid`; returns what the shop received; state `Refunded` |
| Expiry | Requests expire (default 15 minutes); `pay` after expiry reverts |
| Limits | No zero amounts; a per-payment limit (`maxPaymentAmount`, default 500,000 tPKR) |
| Compliance | `COMPLIANCE_ROLE` freezes addresses; a frozen payer, shop or recipient is refused; reason is on chain |
| Circuit breaker | `pause()` by the admin stops pay, refund, send and new requests |
| Safety | Checks-effects-interactions, `nonReentrant`, `SafeERC20`, custom errors |

## 4. Run it

Requirements: Node.js 20+ (22 recommended).

```bash
npm install
```
```bash
npx hardhat compile
```
```bash
npx hardhat test
```
Start the local chain (keep this terminal open):
```bash
npx hardhat node
```
In a second terminal, deploy and seed the demo data (writes the addresses and ABIs into `frontend/src/contracts/`):
```bash
npm run deploy:local
```
Start the app:
```bash
cd frontend && npm install && npm run dev
```
Open http://localhost:5174 and pick a demo account. To use MetaMask instead, click **Connect MetaMask** (it adds the "Rupay local (Hardhat)" network, chain id 31337, RPC `http://127.0.0.1:8545`).

**Every time you restart `npx hardhat node`, run `npm run deploy:local` again** (the local chain starts empty).

**Compiler:** `hardhat.config.js` uses the Solidity compiler from the `solc` npm package (0.8.24), so it compiles offline and on networks that block the compiler download site.

**Optional public test network:** set `SEPOLIA_RPC_URL` and `DEPLOYER_PRIVATE_KEY` (never commit them), then `npx hardhat run scripts/deploy.js --network sepolia`. The demo seed (merchants, balances) runs only on the local chain.

## 5. Demo in 5 minutes

| Step | Do | Shows |
|---|---|---|
| 1 | Sign in as **Fast Cafe** → amount 2,450 → **Create on chain and show QR** | A payment request created by a transaction; the QR holds the pay link |
| 2 | In another window, sign in as **Rufayl Waseem** → open the pay link (or type the request number) → slide to pay | ERC-20 approval, then `pay`; "in block N, x/3 confirmations" |
| 3 | Back on the till | **PAID** from the `PaymentSettled` event, then "Confirmed on chain" |
| 4 | Open the same pay link again | "This request can never be paid again" (pay once) |
| 5 | Rufayl: **Send money** to Taha with a memo | `MoneySent` event in the history |
| 6 | Sign in as **Compliance officer** → Console → freeze **Taha** with a reason; then try **Pause** | Freeze on chain; the pause is refused (Compliance doesn't hold the admin role) |
| 7 | Taha tries to pay a new request | "This account is frozen by Compliance. No money was moved." |
| 8 | **Admin** → Console | Totals, event ledger, reconciliation: all **MATCHED** |
| 9 | Fast Cafe → **Refund** the sale | `PaymentRefunded`; reconciliation still matched |

## 6. Tests and evidence

- `npx hardhat test`: **14 contract tests (D1–D14)**: faucet and minting, normal payment with fee, pay once, refund linked to the original, compliance freeze, circuit breaker, unauthorised roles, limits and fee cap, expiry and cancellation, suspended shop, send money, insufficient balance changes nothing, reconciliation from events. Output: `evidence/contract-tests.txt`.
- `npm run e2e` (with the node, deployment and app running): a browser run of the whole demo with **14 checks**. Output: `evidence/e2e-run.txt`; screenshots in `evidence/screenshots/`.

## 7. Project layout

| Path | What |
|---|---|
| `contracts/RupayToken.sol`, `contracts/RupayPayments.sol` | Smart contracts |
| `test/RupayPayments.test.js` | Contract tests (Hardhat, ethers, chai matchers) |
| `scripts/deploy.js` | Deploy, seed synthetic merchants and customers, write the frontend config |
| `hardhat.config.js` | Compiler (0.8.24, optimizer, cancun), networks, 2-second interval mining for `hardhat node` |
| `frontend/src/lib/chain.ts` | Providers, signers (demo or MetaMask), contract handles, events, error messages |
| `frontend/src/lib/session.tsx` | Signed-in account, shared block clock, chain-refreshing reads |
| `frontend/src/pages/` | Sign-in, Wallet, Till, Console |
| `frontend/src/ds/` | Rupay design system (copied from the EIS: tokens, components) |
| `e2e/dapp_e2e.cjs` | Browser test |

## 8. Mapping to the EIS

| Rupay EIS | Rupay DApp |
|---|---|
| PostgreSQL double-entry ledger is the truth | Smart contracts and their events are the truth |
| One live payment per payment request (unique index) | `pay` succeeds once per request (`Open → Paid`) |
| Reversal linked to the original transaction | `refund(id)` linked to the request |
| Compliance hold | `setFrozen` with a reason on chain |
| Circuit breaker on the rail | `Pausable` |
| Roles and RBAC | `AccessControl` roles (admin, compliance) |
| Reconciliation against Raast's file | Reconciliation of events against on-chain balances and states |
| PENDING until Raast confirms | "In block N" until 3 confirmations |
