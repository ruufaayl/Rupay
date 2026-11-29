// Choose who you are: a demo account on the local chain, or your own MetaMask wallet.
import { Gauge, ShieldCheck, Store, UserRound, Wallet } from "lucide-react";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Alert, Button, Card, Logo } from "../ds/ui";
import { CHAIN_ID, PAYMENTS_ADDRESS, PEOPLE, RPC_URL, short } from "../lib/chain";
import { useBlock, useSession } from "../lib/session";

const HOME: Record<string, string> = { CUSTOMER: "/wallet", MERCHANT: "/till", ADMIN: "/console", COMPLIANCE: "/console", TREASURY: "/console" };
const ICON: Record<string, any> = { CUSTOMER: UserRound, MERCHANT: Store, ADMIN: Gauge, COMPLIANCE: ShieldCheck, TREASURY: Wallet };

export default function SignIn() {
  const { signInDemo, signInMetaMask } = useSession();
  const nav = useNavigate();
  const block = useBlock();
  const [err, setErr] = useState<string | null>(null);
  const [params] = useSearchParams();
  const next = params.get("next");
  const go = (fallback: string) => nav(next && next.startsWith("/") ? next : fallback);
  const groups: [string, string][] = [["CUSTOMER", "Customers"], ["MERCHANT", "Shops"], ["ADMIN", "Rupay staff"], ["COMPLIANCE", ""]];
  return (
    <div className="mx-auto min-h-full max-w-[980px] px-5 py-10">
      <Logo size={30} suffix="DApp" />
      <h1 className="mt-8 font-display text-display-xl text-fg">Dedo <span className="text-brand-accent">mujhay!</span></h1>
      <p className="mt-2 max-w-[640px] text-body text-fg-2">Shop payments on Ethereum. The shop creates a payment request, you pay it once with test rupees (tPKR), and the till shows PAID when the chain confirms it. Everything runs on a local Hardhat chain with a worthless test token.</p>
      <div className="mt-8 grid gap-6 md:grid-cols-[1fr_300px]">
        <Card className="p-5">
          <p className="text-overline uppercase text-fg-muted">Use a demo account</p>
          {groups.map(([role, label]) => {
            const list = PEOPLE.filter((p) => p.role === role || (role === "ADMIN" && p.role === "TREASURY"));
            if (!list.length) return null;
            return (
              <div key={role} className="mt-4">
                {label && <p className="mb-2 text-label text-fg-2">{label}</p>}
                <div className="grid gap-2 sm:grid-cols-2">
                  {list.map((p) => { const Icon = ICON[p.role]; return (
                    <button key={p.key} onClick={async () => { await signInDemo(p.key); go(HOME[p.role]); }}
                      className="flex items-center gap-3 rounded-md border border-line bg-raised px-3 py-2.5 text-left hover:bg-hover">
                      <span aria-hidden className="grid h-9 w-9 place-items-center rounded-full bg-sunken text-fg"><Icon className="h-4 w-4" /></span>
                      <span className="min-w-0"><span className="block text-body-sm font-semibold text-fg">{p.name}</span><span className="ref block text-[11px] text-fg-muted">{short(p.address)} · {p.role.toLowerCase()}</span></span>
                    </button>); })}
                </div>
              </div>
            );
          })}
        </Card>
        <div className="space-y-4">
          <Card className="p-5">
            <p className="text-overline uppercase text-fg-muted">Or your own wallet</p>
            <Button className="mt-3" block variant="secondary" onClick={async () => { setErr(null); try { await signInMetaMask(); go("/wallet"); } catch (e: any) { setErr(e?.message || "Couldn't connect"); } }}>Connect MetaMask</Button>
            <p className="mt-2 text-caption text-fg-2">MetaMask is switched to the local chain. Claim test tokens from the faucet before paying.</p>
            {err && <div className="mt-3"><Alert tone="danger">{err}</Alert></div>}
          </Card>
          <Card className="p-5 text-caption text-fg-2">
            <p className="text-overline uppercase text-fg-muted">Network</p>
            <p className="mt-2">Hardhat local · chain {CHAIN_ID} · block <span className="num font-semibold text-fg">{block}</span></p>
            <p className="mt-1">RPC <span className="ref">{RPC_URL}</span></p>
            <p className="mt-1">Payments contract <span className="ref">{short(PAYMENTS_ADDRESS)}</span></p>
          </Card>
        </div>
      </div>
      <p className="mt-8 text-caption text-fg-muted">CS3017 blockchain project. Test token only: no value, no real money, local chain. Demo accounts use Hardhat's public test keys and must never hold real funds.</p>
    </div>
  );
}
