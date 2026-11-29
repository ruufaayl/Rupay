// Shows a transaction as it moves from "sent" to "in a block" to "confirmed" (3 blocks deep).
import { CheckCircle2, Clock3, Link2 } from "lucide-react";
import { CONFIRMATIONS_FOR_FINAL, short, txLink } from "../lib/chain";
import { useBlock } from "../lib/session";

export interface TxState { hash: string; block?: number; label: string }

export function TxProgress({ tx }: { tx: TxState }) {
  const head = useBlock();
  const conf = tx.block ? Math.max(0, head - tx.block + 1) : 0;
  const final = conf >= CONFIRMATIONS_FOR_FINAL;
  return (
    <div className="rounded-md border border-line bg-sunken p-3 text-body-sm">
      <div className="flex items-center gap-2 font-semibold text-fg">
        {final ? <CheckCircle2 className="h-4 w-4 text-success" aria-hidden /> : <Clock3 className="h-4 w-4 text-processing" aria-hidden />}
        {tx.label}: {!tx.block ? "sent, waiting for a block" : final ? "confirmed" : `in block ${tx.block}, ${conf}/${CONFIRMATIONS_FOR_FINAL} confirmations`}
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line">
        <div className="h-full rounded-full bg-success transition-all" style={{ width: `${Math.min(100, (conf / CONFIRMATIONS_FOR_FINAL) * 100)}%` }} />
      </div>
      <p className="mt-2 flex items-center gap-1.5 text-caption text-fg-2"><Link2 className="h-3.5 w-3.5" aria-hidden />Transaction{" "}
        {txLink(tx.hash) ? <a className="ref underline" href={txLink(tx.hash)!} target="_blank" rel="noreferrer">{short(tx.hash)} on Etherscan</a> : <span className="ref">{short(tx.hash)}</span>}</p>
    </div>
  );
}
