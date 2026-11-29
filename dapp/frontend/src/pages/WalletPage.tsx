// Customer wallet: balance, faucet, pay a shop's request, send money, and history, all read from the chain.
import { ArrowDownLeft, ArrowUpRight, Droplets, RotateCcw, ScanLine, Send, Store } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Shell } from "../components/Shell";
import { QrScanner } from "../components/QrScanner";
import { SlideToPay } from "../components/SlideToPay";
import { TxProgress, type TxState } from "../components/TxProgress";
import { Alert, Button, Card, EmptyState, Input, KV, Select, Skeleton } from "../ds/ui";
import { LOCAL, PEOPLE, allEvents, ensureAllowance, explain, fmt, getRequest, nameOf, openRequests, paymentsAt, short, toUnits, tokenAt,
  type PaymentRequest } from "../lib/chain";
import { useChain, useSession } from "../lib/session";

export default function WalletPage() {
  const { session } = useSession();
  const me = session?.address ?? "";
  const [params, setParams] = useSearchParams();
  const payId = params.get("pay");
  const bal = useChain(async () => (me ? (await tokenAt().balanceOf(me)) as bigint : 0n), [me]);
  const [faucetTx, setFaucetTx] = useState<TxState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const scanned = useCallback((id: string) => { setScanning(false); setParams({ pay: id }); window.scrollTo({ top: 0, behavior: "smooth" }); }, [setParams]);

  const claim = async () => {
    setErr(null);
    try { const tx = await tokenAt(session!.signer).faucet(); setFaucetTx({ hash: tx.hash, label: "Test tokens" }); const r = await tx.wait(); setFaucetTx({ hash: tx.hash, block: r?.blockNumber, label: "Test tokens" }); }
    catch (e) { setErr(explain(e)); }
  };

  return (
    <Shell>
      {scanning && <QrScanner onResult={scanned} onClose={() => setScanning(false)} />}
      <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
        <div className="space-y-4">
          <Card className="!border-night !bg-night p-5 text-night-fg">
            <p className="text-caption text-night-fg">Test rupees (tPKR) on chain</p>
            <p className="mt-1 font-display text-amount-xl num text-night-fg">{bal.data === undefined ? "…" : fmt(bal.data)}</p>
            <p className="mt-2 text-caption text-night-fg">A worthless test token on {LOCAL ? "a local chain" : "the Sepolia test network"}. No real money.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button icon={<ScanLine className="h-4 w-4" />} onClick={() => setScanning(true)}>Scan QR to pay</Button>
              <Button variant="secondary" icon={<Droplets className="h-4 w-4" />} onClick={claim}>Get test tokens</Button>
            </div>
          </Card>
          {faucetTx && <TxProgress tx={faucetTx} />}
          {err && <Alert tone="danger">{err}</Alert>}
          <SendMoney />
        </div>
        <div className="space-y-4">
          {payId ? <PayRequest id={BigInt(payId)} onDone={() => setParams({})} /> : <OpenRequests onPick={(id) => setParams({ pay: String(id) })} onScan={() => setScanning(true)} />}
          <History me={me} />
        </div>
      </div>
    </Shell>
  );
}

function OpenRequests({ onPick, onScan }: { onPick: (id: bigint) => void; onScan: () => void }) {
  const open = useChain(openRequests, []);
  const [id, setId] = useState("");
  return (
    <Card className="p-5">
      <h2 className="font-display text-title-2 text-fg">Pay a shop</h2>
      <p className="mt-1 text-body-sm text-fg-2">Scan the till's QR, type the request number, or pick an open request.</p>
      <Button className="mt-4" size="lg" block icon={<ScanLine className="h-5 w-5" />} onClick={onScan}>Scan QR</Button>
      <div className="mt-4 flex gap-2">
        <div className="flex-1"><Input label="Request number" inputMode="numeric" value={id} onChange={(e) => setId(e.target.value.replace(/\D/g, ""))} /></div>
        <Button className="self-end" disabled={!id} onClick={() => onPick(BigInt(id))}>Open</Button>
      </div>
      <p className="mt-5 text-overline uppercase text-fg-muted">Open requests on chain</p>
      {open.loading ? <Skeleton className="mt-2 h-20" /> : !open.data?.length ? <p className="mt-2 text-body-sm text-fg-2">No open requests. Create one from a shop's till.</p> : (
        <div className="mt-2 divide-y divide-line rounded-md border border-line">
          {open.data.map((r) => (
            <button key={String(r.id)} onClick={() => onPick(r.id)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-hover">
              <Store className="h-4 w-4 text-fg-2" aria-hidden />
              <span className="flex-1"><span className="block text-body-sm font-semibold text-fg">{nameOf(r.merchant)}</span><span className="ref text-[11px] text-fg-muted">#{String(r.id)} · {r.orderRef}</span></span>
              <span className="num font-semibold text-fg">{fmt(r.amount)}</span>
            </button>
          ))}
        </div>
      )}
    </Card>
  );
}

function PayRequest({ id, onDone }: { id: bigint; onDone: () => void }) {
  const { session } = useSession();
  const req = useChain(() => getRequest(id), [String(id)]);
  const bal = useChain(async () => (await tokenAt().balanceOf(session!.address)) as bigint, [session?.address]);
  const [busy, setBusy] = useState(false);
  const [tx, setTx] = useState<TxState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const r = req.data;
  const short_ = r && bal.data !== undefined && bal.data < r.amount;
  const pay = async () => {
    if (!r) return;
    setBusy(true); setErr(null);
    try {
      await ensureAllowance(session!.signer, r.amount);          // let the contract take exactly what this payment needs
      const t = await paymentsAt(session!.signer).pay(id);
      setTx({ hash: t.hash, label: "Payment" });
      const rc = await t.wait();
      setTx({ hash: t.hash, block: rc?.blockNumber, label: "Payment" });
    } catch (e) { setErr(explain(e)); } finally { setBusy(false); }
  };
  if (req.loading) return <Skeleton className="h-64" />;
  if (!r) return <Card className="p-5"><Alert tone="warning" title={`No payment request #${String(id)}`}>Check the number on the till.</Alert><Button className="mt-3" variant="secondary" onClick={onDone}>Back</Button></Card>;
  const paidByMe = r.status === "Paid" && r.payer.toLowerCase() === session?.address.toLowerCase();
  return (
    <Card className="p-5">
      <p className="text-body-sm text-fg-2">You're paying</p>
      <h2 className="font-display text-title-1 text-fg">{nameOf(r.merchant)}</h2>
      <p className="mt-3 font-display text-amount num text-fg">{fmt(r.amount)}</p>
      <dl className="mt-3 rounded-md border border-line px-3 py-1">
        <KV k="Request" v={`#${String(r.id)} · ${r.orderRef}`} mono />
        <KV k="Status on chain" v={r.status} />
        <KV k="Your balance" v={bal.data !== undefined ? fmt(bal.data) : "…"} />
        <KV k="Expires" v={new Date(r.expiresAt * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} />
        <KV k="Shop contract" v={short(r.merchant)} mono />
      </dl>
      <div className="mt-4 space-y-3">
        {tx && <TxProgress tx={tx} />}
        {paidByMe && <Alert tone="success" title="Paid">The shop's till shows PAID. This request can never be paid again.</Alert>}
        {!paidByMe && r.status !== "Open" && <Alert tone="warning" title={`This request is ${r.status.toLowerCase()}`}>Ask the shop for a new QR.</Alert>}
        {err && <Alert tone="danger" title="Not paid">{err}</Alert>}
        {short_ && r.status === "Open" && <Alert tone="warning" title="Not enough tPKR">Get test tokens first.</Alert>}
        {r.status === "Open" && <SlideToPay busy={busy} disabled={!!short_} amount={fmt(r.amount)} onConfirm={pay} />}
        <p className="text-caption text-fg-muted">Your wallet first allows the Rupay contract to take this amount (an ERC-20 approval), then pays. The contract accepts each request once.</p>
        <Button variant="ghost" onClick={onDone}>Back to requests</Button>
      </div>
    </Card>
  );
}

function SendMoney() {
  const { session } = useSession();
  const people = PEOPLE.filter((p) => p.address.toLowerCase() !== session?.address.toLowerCase() && (p.role === "CUSTOMER" || p.role === "MERCHANT"));
  const [to, setTo] = useState(people[0]?.address ?? "");
  const [amount, setAmount] = useState("");
  const [memo, setMemo] = useState("");
  const [busy, setBusy] = useState(false);
  const [tx, setTx] = useState<TxState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const send = async () => {
    setBusy(true); setErr(null);
    try {
      const units = toUnits(amount);
      await ensureAllowance(session!.signer, units);
      const t = await paymentsAt(session!.signer).sendMoney(to, units, memo || "Sent with Rupay");
      setTx({ hash: t.hash, label: "Transfer" });
      const rc = await t.wait(); setTx({ hash: t.hash, block: rc?.blockNumber, label: "Transfer" }); setAmount(""); setMemo("");
    } catch (e) { setErr(explain(e)); } finally { setBusy(false); }
  };
  return (
    <Card className="p-5">
      <h2 className="font-display text-title-3 text-fg">Send money</h2>
      <div className="mt-3 space-y-3">
        <Select label="To" value={to} onChange={(e) => setTo(e.target.value)}>{people.map((p) => <option key={p.key} value={p.address}>{p.name} ({short(p.address)})</option>)}</Select>
        <Input label="Amount (tPKR)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} />
        <Input label="Memo" value={memo} maxLength={60} onChange={(e) => setMemo(e.target.value)} placeholder="Rent, dinner…" />
        <Button block loading={busy} disabled={!amount || Number(amount) <= 0} icon={<Send className="h-4 w-4" />} onClick={send}>Send</Button>
        {tx && <TxProgress tx={tx} />}
        {err && <Alert tone="danger">{err}</Alert>}
      </div>
    </Card>
  );
}

function History({ me }: { me: string }) {
  const ev = useChain(allEvents, []);
  const rows = useMemo(() => (ev.data || []).filter((e) => {
    const a = e.args; const m = me.toLowerCase();
    return [a.payer, a.from, a.to].some((x) => typeof x === "string" && x.toLowerCase() === m);
  }), [ev.data, me]);
  const [, force] = useState(0);
  useEffect(() => { const t = setInterval(() => force((n) => n + 1), 15000); return () => clearInterval(t); }, []);
  return (
    <Card className="p-5">
      <h2 className="font-display text-title-3 text-fg">History (from contract events)</h2>
      {!rows.length ? <div className="mt-3"><EmptyState title="Nothing yet" body="Payments, refunds and transfers you make appear here, read straight from the chain." /></div> : (
        <ul className="mt-3 divide-y divide-line">
          {rows.map((e) => {
            const out = e.name === "PaymentSettled" || (e.name === "MoneySent" && e.args.from.toLowerCase() === me.toLowerCase());
            const Icon = e.name === "PaymentRefunded" ? RotateCcw : out ? ArrowUpRight : ArrowDownLeft;
            const title = e.name === "PaymentSettled" ? `Paid ${nameOf(e.args.merchant)}` : e.name === "PaymentRefunded" ? `Refund from ${nameOf(e.args.merchant)}`
              : out ? `Sent to ${nameOf(e.args.to)}` : `Received from ${nameOf(e.args.from)}`;
            return (
              <li key={e.tx + e.logIndex} className="flex items-center gap-3 py-2.5">
                <span className="grid h-9 w-9 place-items-center rounded-full bg-sunken text-fg-2"><Icon className="h-4 w-4" aria-hidden /></span>
                <span className="min-w-0 flex-1"><span className="block truncate text-body-sm font-medium text-fg">{title}</span>
                  <span className="ref block text-[11px] text-fg-muted">block {e.block} · {short(e.tx)}{e.args.memo ? ` · ${e.args.memo}` : ""}{e.args.id !== undefined ? ` · request #${String(e.args.id)}` : ""}</span></span>
                <span className={`num text-body-sm font-semibold ${out ? "text-fg" : "text-success"}`}>{out ? "−" : "+"}{fmt(e.args.amount)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export type { PaymentRequest };
