// Console: contract status, controls (admin, compliance), the on-chain event ledger, and reconciliation checks that
// rebuild totals from events and compare them with balances and request states on chain.
import { CheckCircle2, Pause, Play, ShieldAlert, XCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { Shell } from "../components/Shell";
import { Alert, Badge, Button, Card, Input, Metric, Select } from "../ds/ui";
import { LOCAL, PEOPLE, PAYMENTS_ADDRESS, allEvents, explain, fmt, getRequest, nameOf, paymentsAt, resetDemo, short, tokenAt, type LedgerEvent } from "../lib/chain";
import { useChain, useSession } from "../lib/session";

const LABEL: Record<string, string> = {
  PaymentRequestCreated: "Request created", PaymentSettled: "Payment settled", PaymentRefunded: "Refunded", MoneySent: "Money sent",
  PaymentRequestCancelled: "Request cancelled", AddressFrozen: "Freeze changed", MerchantRegistered: "Shop registered",
  MerchantStatusChanged: "Shop status", Paused: "Paused", Unpaused: "Resumed", FeeChanged: "Fee changed", LimitChanged: "Limit changed",
  RoleGranted: "Role granted", RoleRevoked: "Role revoked",
};

export default function ConsolePage() {
  const { session } = useSession();
  const role = session?.person?.role;
  const state = useChain(async () => {
    const pay = paymentsAt();
    const [paused, feeBps, limit, treasury] = await Promise.all([pay.paused(), pay.feeBps(), pay.maxPaymentAmount(), pay.treasury()]);
    const frozen = await Promise.all(PEOPLE.map(async (p) => [p.address, await pay.frozen(p.address)] as const));
    return { paused: paused as boolean, feeBps: Number(feeBps), limit: limit as bigint, treasury: treasury as string, frozen: new Map(frozen) };
  }, []);
  const ev = useChain(allEvents, []);
  const totals = useMemo(() => {
    const e = ev.data || [];
    const settled = e.filter((x) => x.name === "PaymentSettled");
    return { count: settled.length, value: settled.reduce((a, x) => a + (x.args.amount as bigint), 0n), fees: settled.reduce((a, x) => a + (x.args.fee as bigint), 0n),
      refunds: e.filter((x) => x.name === "PaymentRefunded").length, sends: e.filter((x) => x.name === "MoneySent").length };
  }, [ev.data]);

  return (
    <Shell wide>
      <h1 className="font-display text-title-1 text-fg">Console</h1>
      <p className="mt-1 text-body-sm text-fg-2">Everything here is read from the payments contract <span className="ref">{short(PAYMENTS_ADDRESS)}</span>. Actions need the right on-chain role.</p>
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Metric label="Payments settled" value={totals.count} />
        <Metric label="Value settled" value={fmt(totals.value)} />
        <Metric label="Fees to treasury" value={fmt(totals.fees)} sub={state.data ? `${state.data.feeBps / 100}% fee` : ""} />
        <Metric label="Refunds / transfers" value={`${totals.refunds} / ${totals.sends}`} />
        <Metric label="Payments" value={state.data?.paused ? "Paused" : "Running"} tone={state.data?.paused ? "danger" : "success"} sub={state.data ? `limit ${fmt(state.data.limit)}` : ""} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_420px]">
        <div className="space-y-6">
          <Reconciliation events={ev.data || []} treasury={state.data?.treasury} />
          <Ledger events={ev.data || []} />
        </div>
        <div className="space-y-6">
          <Controls role={role} paused={!!state.data?.paused} frozen={state.data?.frozen} />
        </div>
      </div>
    </Shell>
  );
}

function Controls({ role, paused, frozen }: { role?: string; paused: boolean; frozen?: Map<string, boolean> }) {
  const { session } = useSession();
  const [who, setWho] = useState(PEOPLE.find((p) => p.role === "CUSTOMER")?.address ?? "");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const run = async (key: string, fn: () => Promise<any>, ok: string) => {
    setBusy(key); setMsg(null);
    try { await (await fn()).wait(); setMsg({ tone: "success", text: ok }); } catch (e) { setMsg({ tone: "danger", text: explain(e) }); } finally { setBusy(null); }
  };
  const pay = () => paymentsAt(session!.signer);
  const isFrozen = frozen?.get(who);
  return (
    <>
      <Card className="p-5">
        <h2 className="font-display text-title-3 text-fg">Circuit breaker</h2>
        <p className="mt-1 text-body-sm text-fg-2">Stops every payment, refund and transfer at once. Admin role only.</p>
        <Button className="mt-3" block variant={paused ? "primary" : "danger"} loading={busy === "pause"} icon={paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
          onClick={() => run("pause", () => (paused ? pay().unpause() : pay().pause()), paused ? "Payments resumed." : "Payments paused.")}>
          {paused ? "Resume payments" : "Pause all payments"}
        </Button>
        {role !== "ADMIN" && <p className="mt-2 text-caption text-fg-muted">You are signed in as {role?.toLowerCase() ?? "a wallet"}: the contract will refuse this, and you'll see why.</p>}
      </Card>
      <Card className="p-5">
        <h2 className="font-display text-title-3 text-fg">Compliance freeze</h2>
        <p className="mt-1 text-body-sm text-fg-2">A frozen address can't pay, be paid or send. Compliance role only, with a reason on chain.</p>
        <div className="mt-3 space-y-3">
          <Select label="Address" value={who} onChange={(e) => setWho(e.target.value)}>
            {PEOPLE.filter((p) => p.role === "CUSTOMER" || p.role === "MERCHANT").map((p) => <option key={p.key} value={p.address}>{p.name}{frozen?.get(p.address) ? " (frozen)" : ""}</option>)}
          </Select>
          <Input label="Reason (recorded on chain)" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Watch-list match / false positive" />
          <Button block variant={isFrozen ? "secondary" : "danger"} loading={busy === "freeze"} disabled={!reason} icon={<ShieldAlert className="h-4 w-4" />}
            onClick={() => run("freeze", () => pay().setFrozen(who, !isFrozen, reason), isFrozen ? "Address unfrozen." : "Address frozen.")}>
            {isFrozen ? "Unfreeze" : "Freeze"} {nameOf(who)}
          </Button>
        </div>
      </Card>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      {!LOCAL && (
        <Card className="p-5">
          <h2 className="font-display text-title-3 text-fg">Shared demo</h2>
          <p className="mt-1 text-body-sm text-fg-2">Everyone with the link uses the same demo accounts. If someone left an account frozen or payments paused, put the demo back to normal.</p>
          <Button className="mt-3" block variant="secondary" loading={busy === "reset"} onClick={async () => { setBusy("reset"); setMsg(null); try { await resetDemo(); setMsg({ tone: "success", text: "Demo reset: accounts unfrozen, payments running." }); } catch (e: any) { setMsg({ tone: "danger", text: e?.message || "Reset failed" }); } finally { setBusy(null); } }}>Reset demo state</Button>
        </Card>
      )}
      <Card className="p-5 text-body-sm text-fg-2">
        <h2 className="font-display text-title-3 text-fg">Who can do what</h2>
        <ul className="mt-2 space-y-1">
          <li><b className="text-fg">Admin:</b> register shops, set fee and limit, pause and resume.</li>
          <li><b className="text-fg">Compliance:</b> freeze and unfreeze addresses, with a reason.</li>
          <li><b className="text-fg">Shops:</b> create, cancel and refund their own requests.</li>
          <li><b className="text-fg">Customers:</b> pay a request once; send money.</li>
        </ul>
      </Card>
    </>
  );
}

function Reconciliation({ events, treasury }: { events: LedgerEvent[]; treasury?: string }) {
  const checks = useChain(async () => {
    if (!treasury) return [];
    const settled = events.filter((e) => e.name === "PaymentSettled");
    const refunded = events.filter((e) => e.name === "PaymentRefunded");
    const created = events.filter((e) => e.name === "PaymentRequestCreated");
    const fees = settled.reduce((a, e) => a + (e.args.fee as bigint), 0n);
    const treasuryBal: bigint = await tokenAt().balanceOf(treasury);
    const ids = new Set<string>(); let dupes = 0;
    for (const e of settled) { const k = String(e.args.id); if (ids.has(k)) dupes++; ids.add(k); }
    const reqs = await Promise.all(created.map((e) => getRequest(e.args.id)));
    const paidState = reqs.filter((r) => r && (r.status === "Paid" || r.status === "Refunded")).length;
    const refundedState = reqs.filter((r) => r?.status === "Refunded").length;
    const refundsLinked = refunded.every((r) => ids.has(String(r.args.id)));
    return [
      { name: "Treasury balance equals the fees in PaymentSettled events", ok: treasuryBal === fees, detail: `${fmt(treasuryBal)} on chain · ${fmt(fees)} from events` },
      { name: "Every request was paid at most once", ok: dupes === 0, detail: `${settled.length} settlements, ${dupes} duplicates` },
      { name: "Paid or refunded requests match settlement events", ok: paidState === settled.length, detail: `${paidState} in state · ${settled.length} events` },
      { name: "Every refund is linked to a settled payment", ok: refundsLinked && refundedState === refunded.length, detail: `${refunded.length} refunds` },
    ];
  }, [events.length, treasury]);
  return (
    <Card className="p-5">
      <h2 className="font-display text-title-3 text-fg">Reconciliation</h2>
      <p className="mt-1 text-body-sm text-fg-2">Totals rebuilt from the event log, compared with balances and request states held by the contracts.</p>
      <ul className="mt-3 space-y-2">
        {(checks.data || []).map((c) => (
          <li key={c.name} className="flex items-start gap-2.5 rounded-md border border-line px-3 py-2">
            {c.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden />}
            <span className="flex-1"><span className="block text-body-sm font-semibold text-fg">{c.name}</span><span className="text-caption text-fg-2">{c.detail}</span></span>
            <Badge tone={c.ok ? "success" : "danger"}>{c.ok ? "MATCHED" : "BREAK"}</Badge>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Ledger({ events }: { events: LedgerEvent[] }) {
  return (
    <Card className="p-5">
      <h2 className="font-display text-title-3 text-fg">On-chain event ledger</h2>
      <div className="mt-3 max-h-[460px] overflow-auto">
        <table className="w-full text-left text-body-sm">
          <thead className="sticky top-0 bg-surface text-caption text-fg-2"><tr><th className="py-2 pr-3">Block</th><th className="pr-3">Event</th><th className="pr-3">Details</th><th className="pr-3 text-right">Amount</th><th>Tx</th></tr></thead>
          <tbody className="divide-y divide-line">
            {events.map((e) => (
              <tr key={e.tx + e.logIndex}>
                <td className="num py-2 pr-3 text-fg-2">{e.block}</td>
                <td className="pr-3 font-semibold text-fg">{LABEL[e.name] ?? e.name}</td>
                <td className="pr-3 text-fg-2">{describe(e)}</td>
                <td className="num pr-3 text-right">{e.args.amount !== undefined ? fmt(e.args.amount) : ""}</td>
                <td className="ref text-[11px] text-fg-muted">{short(e.tx)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function describe(e: LedgerEvent): string {
  const a = e.args;
  switch (e.name) {
    case "PaymentRequestCreated": return `#${a.id} by ${nameOf(a.merchant)} · ${a.orderRef}`;
    case "PaymentSettled": return `#${a.id} ${nameOf(a.payer)} → ${nameOf(a.merchant)} · fee ${fmt(a.fee)}`;
    case "PaymentRefunded": return `#${a.id} ${nameOf(a.merchant)} → ${nameOf(a.payer)} · ${a.reason}`;
    case "MoneySent": return `${nameOf(a.from)} → ${nameOf(a.to)} · ${a.memo}`;
    case "AddressFrozen": return `${nameOf(a.account)} ${a.frozen ? "frozen" : "unfrozen"} · ${a.reason}`;
    case "MerchantRegistered": return `${a.name} (${short(a.merchant)})`;
    case "Paused": case "Unpaused": return `by ${nameOf(a.account)}`;
    case "RoleGranted": return `to ${nameOf(a.account)}`;
    default: return "";
  }
}
