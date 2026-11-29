// Chain access for the Rupay DApp. Two ways to sign:
//  - Demo accounts: the local Hardhat chain's well-known TEST accounts (public test mnemonic), so the demo runs
//    with no browser extension. Only ever used against the local chain (chain id 31337).
//  - MetaMask: any injected wallet, switched to the local chain.
// The contracts are the system of record: every screen reads state and history from the chain itself.
import { AbstractSigner, BrowserProvider, Contract, HDNodeWallet, JsonRpcProvider, Mnemonic, NonceManager, formatUnits, parseUnits,
  type ContractRunner, type EventLog, type Provider, type Signer, type TransactionRequest, type TransactionResponse } from "ethers";
import deployment from "../contracts/deployment.json";
import PaymentsArtifact from "../contracts/RupayPayments.json";
import TokenArtifact from "../contracts/RupayToken.json";

// Typed explicitly: the JSON's shape differs by mode (local, Sepolia ready, or a setup page without addresses).
interface Deployment { network: string; chainId: number; status?: string; explorer?: string; deployer?: string;
  RupayToken?: string; RupayPayments?: string; block?: number; people: Record<string, unknown> }
const dep = deployment as unknown as Deployment;
/** Local Hardhat chain (laptop) or a public test network (Sepolia, used by the Vercel deployment). */
export const LOCAL = dep.network === "localhost" || dep.network === "hardhat";
/** "ready" when the contracts are deployed; otherwise "setup-required", "invalid-mnemonic" or "needs-funds". */
export const STATUS_ON_SERVER: string = LOCAL ? "ready" : dep.status ?? "setup-required";
export const READY = STATUS_ON_SERVER === "ready";
export const DEPLOYER = dep.deployer;
export const EXPLORER = dep.explorer;
export const RPC_URL: string = LOCAL ? ((import.meta.env.VITE_RPC_URL as string) || `http://${location.hostname}:8545`) : `${location.origin}/api/rpc`;
export const CHAIN_ID = dep.chainId;
export const NETWORK_NAME = LOCAL ? "Hardhat local" : "Sepolia testnet";
export const CONFIRMATIONS_FOR_FINAL = 3;          // shown as "confirmed" after 3 blocks (like the EIS sandbox)
const TEST_MNEMONIC = "test test test test test test test test test test test junk"; // Hardhat's public test accounts

export type Role = "ADMIN" | "COMPLIANCE" | "TREASURY" | "MERCHANT" | "CUSTOMER";
export interface Person { key: string; index: number; name: string; address: string; role: Role }
export const PEOPLE: Person[] = Object.entries(dep.people as Record<string, Omit<Person, "key">>)
  .map(([key, p]) => ({ key, ...p }));
export const nameOf = (addr?: string | null) =>
  addr ? PEOPLE.find((p) => p.address.toLowerCase() === addr.toLowerCase())?.name ?? short(addr) : "";
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export const readProvider = new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true, batchMaxCount: 10 });
readProvider.pollingInterval = LOCAL ? 1000 : 4000;

export function tokenAt(runner: ContractRunner = readProvider) { return new Contract(dep.RupayToken ?? "", TokenArtifact.abi, runner); }
export function paymentsAt(runner: ContractRunner = readProvider) { return new Contract(dep.RupayPayments ?? "", PaymentsArtifact.abi, runner); }
export const PAYMENTS_ADDRESS = dep.RupayPayments ?? "";
export const txLink = (hash: string) => (EXPLORER ? `${EXPLORER}/tx/${hash}` : null);
export const FROM_BLOCK: number = dep.block ?? 0;

// tPKR has 2 decimals, like rupees and paisa.
export const toUnits = (rupees: string | number) => parseUnits(String(rupees || 0), 2);
export const fmt = (units: bigint | number) =>
  `Rs ${Number(formatUnits(units, 2)).toLocaleString("en-PK", { maximumFractionDigits: 2 })}`;

/** On Sepolia the demo accounts are signed for by the server (/api/relay), so visitors need no wallet or test ETH.
 *  It behaves like any ethers signer, so the pages are the same on the laptop and on the live site. */
class RelaySigner extends AbstractSigner {
  constructor(private persona: string, private addr: string, provider: Provider) { super(provider); }
  async getAddress() { return this.addr; }
  connect(provider: Provider | null) { return new RelaySigner(this.persona, this.addr, provider ?? readProvider); }
  async signTransaction(): Promise<string> { throw new Error("Demo accounts are signed for by the Rupay relayer."); }
  async signMessage(): Promise<string> { throw new Error("Not available for demo accounts."); }
  async signTypedData(): Promise<string> { throw new Error("Not available for demo accounts."); }
  async sendTransaction(tx: TransactionRequest): Promise<TransactionResponse> {
    const to = typeof tx.to === "string" ? tx.to : await (tx.to as any)?.getAddress?.();
    const r = await fetch("/api/relay", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ persona: this.persona, to, data: tx.data }) });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(body?.error?.message || "The relayer refused this transaction."), { data: body?.error?.data, shortMessage: body?.error?.message });
    for (let i = 0; i < 40; i++) {                       // the node may take a moment to see the new transaction
      const t = await readProvider.getTransaction(body.hash);
      if (t) return t;
      await new Promise((res) => setTimeout(res, 750));
    }
    throw new Error(`Sent (${body.hash}) but not visible yet. Check the explorer.`);
  }
}
export async function resetDemo() {
  const r = await fetch("/api/relay", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ persona: "admin", action: "reset-demo" }) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error?.message || "Reset failed");
}

const signerCache = new Map<number, Signer>();
export function demoSigner(index: number): Signer {
  if (!LOCAL) {
    const p = PEOPLE.find((x) => x.index === index)!;
    if (!signerCache.has(index)) signerCache.set(index, new RelaySigner(p.key, p.address, readProvider));
    return signerCache.get(index)!;
  }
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
  catch (e) {
    if (!LOCAL) throw new Error("Switch your wallet to the Sepolia test network, then try again.");
    await eth.request({ method: "wallet_addEthereumChain", params: [{ chainId: hex, chainName: "Rupay local (Hardhat)", rpcUrls: [RPC_URL], nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 } }] });
  }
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
// Event history is read once and then only the new blocks, in chunks (public RPC providers cap the block range of
// a single log query; the chunk shrinks automatically if a provider refuses it).
let eventCache: LedgerEvent[] = [];
let scannedTo = FROM_BLOCK - 1;
let chunk = LOCAL ? 100_000 : 2_000;
let scanning: Promise<LedgerEvent[]> | null = null;
async function scan(): Promise<LedgerEvent[]> {
  const pay = paymentsAt();
  const head = await readProvider.getBlockNumber();
  while (scannedTo < head) {
    const from = scannedTo + 1, to = Math.min(head, from + chunk - 1);
    let logs: EventLog[];
    try { logs = (await pay.queryFilter("*", from, to)) as EventLog[]; }
    catch (e) { if (chunk > 10) { chunk = Math.max(10, Math.floor(chunk / 4)); continue; } throw e; }
    eventCache = eventCache.concat(logs.filter((l) => l.fragment).map((l) => ({
      name: l.fragment.name, block: l.blockNumber, tx: l.transactionHash, logIndex: l.index,
      args: Object.fromEntries(l.fragment.inputs.map((inp, i) => [inp.name, l.args[i]])),
    })));
    scannedTo = to;
  }
  return [...eventCache].sort((a, b) => b.block - a.block || b.logIndex - a.logIndex);
}
export async function allEvents(): Promise<LedgerEvent[]> {
  if (!scanning) scanning = scan().finally(() => { scanning = null; });
  return scanning;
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
