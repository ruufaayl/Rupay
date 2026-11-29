// Shop till: create a payment request on chain, show it as a QR, flip to PAID when the chain says so; refunds.
import { AnimatePresence, motion } from "framer-motion";
import { Check, RotateCcw } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useMemo, useState } from "react";
import { Shell } from "../components/Shell";
import { TxProgress, type TxState } from "../components/TxProgress";
import { Alert, Button, Card, EmptyState, Input } from "../ds/ui";
import { CONFIRMATIONS_FOR_FINAL, allEvents, ensureAllowance, explain, fmt, getRequest, nameOf, paymentsAt, short, toUnits } from "../lib/chain";
import { useBlock, useChain, useSession } from "../lib/session";

export default function TillPage() {
  // The till reads the signed-in shop, so it renders only inside the Shell, after the session is restored.
  return <Shell><Till /></Shell>;
}

function Till() {
  const { session } = useSession();
  const me = session!.address;
  const [amount, setAmount] = useState("");
  const [reqId, setReqId] = useState<bigint | null>(null);
  const [tx, setTx] = useState<TxState | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const head = useBlock();
  const req = useChain(async () => (reqId ? getRequest(reqId) : null), [String(reqId)]);
  const settled = useChain(async () => (reqId ? (await allEvents()).find((e) => e.name === "PaymentSettled" && e.args.id === reqId) ?? null : null), [String(reqId)]);
  const conf = settled.data ? head - settled.data.block + 1 : 0;
  const paid = req.data?.status === "Paid";

  const create = async () => {
    setBusy(true); setErr(null); setTx(null);
    try {
      const pay = paymentsAt(session!.signer);
      const t = await pay.createPaymentRequest(toUnits(amount), `ORD-${Date.now().toString(36).toUpperCase()}`, 900);
      setTx({ hash: t.hash, label: "Payment request" });
      const rc = await t.wait();
      const ev = rc!.logs.map((l: any) => { try { return pay.interface.parseLog(l); } catch { return null; } }).find((e: any) => e?.name === "PaymentRequestCreated");
      setReqId(ev!.args.id as bigint);
      setTx({ hash: t.hash, block: rc!.blockNumber, label: "Payment request" });
    } catch (e) { setErr(explain(e)); } finally { setBusy(false); }
  };
  const link = reqId ? `${location.origin}/wallet?pay=${reqId}` : "";

  return (
    <>
      <div className="grid gap-6 lg:grid-cols-[440px_1fr]">
        <Card className="relative overflow-hidden p-5">
          <p className="text-overline uppercase text-fg-muted">{nameOf(me)} · till</p>
          {!reqId ? (
            <>
              <h2 className="mt-2 font-display text-title-1 text-fg">New sale</h2>
              <div className="mt-4"><Input label="Amount (tPKR)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} /></div>
              <div className="mt-2 grid grid-cols-4 gap-2">{[250, 850, 2450, 5000].map((v) => <Button key={v} size="sm" variant="secondary" onClick={() => setAmount(String(v))}>{v.toLocaleString()}</Button>)}</div>
              <Button className="mt-4" size="lg" block loading={busy} disabled={!amount || Number(amount) <= 0} onClick={create}>Create on chain and show QR</Button>
            </>
          ) : (
            <div className="mt-2 flex flex-col items-center text-center">
              <p className="text-body-sm text-fg-2">Request #{String(reqId)} · {req.data?.orderRef}</p>
              <p className="font-display text-amount num text-fg">{req.data ? fmt(req.data.amount) : "…"}</p>
              <div className="relative mt-3 rounded-lg bg-white p-3">
                <QRCodeSVG value={link} size={220} level="M" title={`Pay request ${reqId}`} />
                <AnimatePresence>
                  {paid && (
                    <motion.div initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }} className="absolute inset-0 grid place-items-center rounded-lg bg-success text-white">
                      <div><Check className="mx-auto h-14 w-14" aria-hidden /><p className="font-display text-display">PAID</p>
                        <p className="text-caption opacity-90">{conf >= CONFIRMATIONS_FOR_FINAL ? "Confirmed on chain" : `${Math.max(conf, 0)}/${CONFIRMATIONS_FOR_FINAL} confirmations`}</p></div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
              <p className="mt-3 text-caption text-fg-2">{paid ? `Paid by ${nameOf(req.data!.payer)} in block ${settled.data?.block ?? "…"}` : "Waiting for the customer to pay. The till turns PAID only when the PaymentSettled event is on chain."}</p>
              <p className="ref mt-1 break-all text-[11px] text-fg-muted">{link}</p>
              <Button className="mt-4" variant={paid ? "primary" : "secondary"} onClick={() => { setReqId(null); setAmount(""); setTx(null); }}>New sale</Button>
            </div>
          )}
          <div className="mt-4 space-y-3">{tx && !paid && <TxProgress tx={tx} />}{err && <Alert tone="danger">{err}</Alert>}</div>
        </Card>
        <Sales me={me} />
      </div>
    </>
  );
}

function Sales({ me }: { me: string }) {
  const { session } = useSession();
  const ev = useChain(allEvents, []);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const rows = useMemo(() => {
    const all = ev.data || [];
    const refunded = new Set(all.filter((e) => e.name === "PaymentRefunded").map((e) => String(e.args.id)));
    return all.filter((e) => e.name === "PaymentSettled" && e.args.merchant.toLowerCase() === me.toLowerCase())
      .map((e) => ({ ...e, refunded: refunded.has(String(e.args.id)) }));
  }, [ev.data, me]);
  const refund = async (id: bigint, net: bigint) => {
    setBusy(String(id)); setErr(null);
    try { await ensureAllowance(session!.signer, net); await (await paymentsAt(session!.signer).refund(id, "Refund at the till")).wait(); }
    catch (e) { setErr(explain(e)); } finally { setBusy(null); }
  };
  return (
    <Card className="p-5">
      <h2 className="font-display text-title-3 text-fg">Sales on chain</h2>
      {err && <div className="mt-3"><Alert tone="danger">{err}</Alert></div>}
      {!rows.length ? <div className="mt-3"><EmptyState title="No sales yet" body="Paid requests appear here from the PaymentSettled events." /></div> : (
        <ul className="mt-3 divide-y divide-line">
          {rows.map((e) => (
            <li key={e.tx} className="flex items-center gap-3 py-2.5">
              <span className="min-w-0 flex-1"><span className="block text-body-sm font-semibold text-fg">Request #{String(e.args.id)} · {nameOf(e.args.payer)}</span>
                <span className="ref block text-[11px] text-fg-muted">block {e.block} · {short(e.tx)} · fee {fmt(e.args.fee)}</span></span>
              <span className="num font-semibold text-fg">{fmt(e.args.amount)}</span>
              {e.refunded ? <span className="text-caption text-fg-2">Refunded</span>
                : <Button size="sm" variant="secondary" loading={busy === String(e.args.id)} icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => refund(e.args.id as bigint, (e.args.amount as bigint) - (e.args.fee as bigint))}>Refund</Button>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
