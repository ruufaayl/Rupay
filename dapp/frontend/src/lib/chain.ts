// Chain access for the Rupay DApp. Two ways to sign:
//  - Demo accounts: the local Hardhat chain's well-known TEST accounts (public test mnemonic), so the demo runs
//    with no browser extension. Only ever used against the local chain (chain id 31337).
//  - MetaMask: any injected wallet, switched to the local chain.
// The contracts are the system of record: every screen reads state and history from the chain itself.
import { BrowserProvider, Contract, HDNodeWallet, JsonRpcProvider, Mnemonic, NonceManager, formatUnits, parseUnits,
  type ContractRunner, type EventLog, type Signer } from "ethers";
import deployment from "../contracts/deployment.json";
import PaymentsArtifact from "../contracts/RupayPayments.json";
import TokenArtifact from "../contracts/RupayToken.json";

export const RPC_URL: string = (import.meta.env.VITE_RPC_URL as string) || `http://${location.hostname}:8545`;
export const CHAIN_ID = deployment.chainId;
export const CONFIRMATIONS_FOR_FINAL = 3;          // shown as "confirmed" after 3 blocks (like the EIS sandbox)
const TEST_MNEMONIC = "test test test test test test test test test test test junk"; // Hardhat's public test accounts

export type Role = "ADMIN" | "COMPLIANCE" | "TREASURY" | "MERCHANT" | "CUSTOMER";
export interface Person { key: string; index: number; name: string; address: string; role: Role }
export const PEOPLE: Person[] = Object.entries(deployment.people as Record<string, Omit<Person, "key">>)
  .map(([key, p]) => ({ key, ...p }));
export const nameOf = (addr?: string | null) =>
  addr ? PEOPLE.find((p) => p.address.toLowerCase() === addr.toLowerCase())?.name ?? short(addr) : "";
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export const readProvider = new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true });
readProvider.pollingInterval = 1000;

export function tokenAt(runner: ContractRunner = readProvider) { return new Contract(deployment.RupayToken, TokenArtifact.abi, runner); }
export function paymentsAt(runner: ContractRunner = readProvider) { return new Contract(deployment.RupayPayments, PaymentsArtifact.abi, runner); }
export const PAYMENTS_ADDRESS = deployment.RupayPayments;
export const FROM_BLOCK = deployment.block ?? 0;

// tPKR has 2 decimals, like rupees and paisa.
export const toUnits = (rupees: string | number) => parseUnits(String(rupees || 0), 2);
export const fmt = (units: bigint | number) =>
  `Rs ${Number(formatUnits(units, 2)).toLocaleString("en-PK", { maximumFractionDigits: 2 })}`;

const signerCache = new Map<number, Signer>();
export function demoSigner(index: number): Signer {
  if (!signerCache.has(index)) {
    const w = HDNodeWallet.fromMnemonic(Mnemonic.fromPhrase(TEST_MNEMONIC), `m/44'/60'/0'/0/${index}`).connect(readProvider);
    signerCache.set(index, new NonceManager(w));
  }
  return signerCache.get(index)!;
}

export async function metaMaskSigner(): Promise<Signer> {
  const eth = (window as any).ethereum;
  if (!eth) throw new Error("No browser wallet found. Install MetaMask, or use a demo account.");
  const hex = "0x" + CHAIN_ID.toString(16);
  try { await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] }); }
  catch { await eth.request({ method: "wallet_addEthereumChain", params: [{ chainId: hex, chainName: "Rupay local (Hardhat)", rpcUrls: [RPC_URL], nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 } }] }); }
  const provider = new BrowserProvider(eth);
  await provider.send("eth_requestAccounts", []);
  return provider.getSigner();
}

// ------------------------------------------------------------------ requests and history, rebuilt from events
export const STATUS = ["None", "Open", "Paid", "Refunded", "Cancelled"] as const;
export type RequestStatus = (typeof STATUS)[number];
export interface PaymentRequest {
  id: bigint; merchant: string; amount: bigint; fee: bigint; orderRef: string; status: RequestStatus;
  payer: string; createdAt: number; expiresAt: number; paidAt: number;
}

export async function getRequest(id: bigint): Promise<PaymentRequest | null> {
  const r = await paymentsAt().getPaymentRequest(id);
  if (Number(r.status) === 0) return null;
  return { id, merchant: r.merchant, amount: r.amount, fee: r.fee, orderRef: r.orderRef, status: STATUS[Number(r.status)],
    payer: r.payer, createdAt: Number(r.createdAt), expiresAt: Number(r.expiresAt), paidAt: Number(r.paidAt) };
}

export interface LedgerEvent { name: string; block: number; tx: string; logIndex: number; args: Record<string, any> }
export async function allEvents(): Promise<LedgerEvent[]> {
  const pay = paymentsAt();
  const logs = (await pay.queryFilter("*", FROM_BLOCK)) as EventLog[];
  return logs.filter((l) => l.fragment).map((l) => ({
    name: l.fragment.name, block: l.blockNumber, tx: l.transactionHash, logIndex: l.index,
    args: Object.fromEntries(l.fragment.inputs.map((inp, i) => [inp.name, l.args[i]])),
  })).sort((a, b) => b.block - a.block || b.logIndex - a.logIndex);
}

export async function openRequests(): Promise<PaymentRequest[]> {
  const events = await allEvents();
  const ids = events.filter((e) => e.name === "PaymentRequestCreated").map((e) => e.args.id as bigint);
  const now = Math.floor(Date.now() / 1000);
  const rows = await Promise.all(ids.map(getRequest));
  return rows.filter((r): r is PaymentRequest => !!r && r.status === "Open" && r.expiresAt > now);
}

/** Make sure the payments contract may move `amount` of the signer's tPKR (an ERC-20 approval). */
export async function ensureAllowance(signer: Signer, amount: bigint) {
  const me = await signer.getAddress();
  const token = tokenAt(signer);
  const current: bigint = await token.allowance(me, PAYMENTS_ADDRESS);
  if (current < amount) await (await token.approve(PAYMENTS_ADDRESS, amount * 10n > amount ? amount * 10n : amount)).wait();
}

/** Turn a contract revert into plain words. */
export function explain(e: any): string {
  let name: string | undefined = e?.revert?.name;
  // ethers may return the raw revert data without naming the custom error: decode it with both contracts' ABIs.
  const data: string | undefined = e?.data || e?.info?.error?.data?.data || e?.error?.data;
  if (!name && typeof data === "string" && data.startsWith("0x")) {
    for (const iface of [paymentsAt().interface, tokenAt().interface]) {
      try { name = iface.parseError(data)?.name; if (name) break; } catch { /* not this contract */ }
    }
  }
  name = name || e?.shortMessage;
  const map: Record<string, string> = {
    RequestNotOpen: "This request is already paid, refunded or cancelled.",
    RequestExpired: "This payment request has expired. Ask the shop for a new QR.",
    AccountFrozen: "This account is frozen by Compliance. No money was moved.",
    EnforcedPause: "Payments are paused by Rupay operations (circuit breaker). No money was moved.",
    AboveLimit: "That amount is above the per-payment limit.",
    InvalidAmount: "Enter an amount above zero.",
    NotActiveMerchant: "This shop is not active on Rupay.",
    CannotPaySelf: "You cannot pay yourself.",
    ERC20InsufficientBalance: "Not enough tPKR. Get test tokens from the faucet first.",
    FaucetCoolingDown: "You already claimed test tokens today. Try again tomorrow.",
    AccessControlUnauthorizedAccount: "This account doesn't have the role for that action.",
    NotRequestMerchant: "Only the shop that created this request can do that.",
  };
  if (name && map[name]) return map[name];
  if (e?.code === "ACTION_REJECTED") return "You cancelled the transaction in your wallet.";
  return e?.shortMessage || e?.message || "The transaction failed.";
}
