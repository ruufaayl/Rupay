// Slide to authorise (reused from the Rupay EIS wallet), with a keyboard alternative (Enter or Space).
import { animate, motion, useMotionValue, useTransform } from "framer-motion";
import { ChevronsRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export function SlideToPay({ onConfirm, busy, disabled, amount, verb = "pay" }: { onConfirm: () => void; busy: boolean; disabled?: boolean; amount: string; verb?: string }) {
  const track = useRef<HTMLDivElement>(null);
  const x = useMotionValue(0);
  const [max, setMax] = useState(260);
  useEffect(() => { const m = () => track.current && setMax(track.current.offsetWidth - 60); m(); window.addEventListener("resize", m); return () => window.removeEventListener("resize", m); }, []);
  useEffect(() => { if (!busy) animate(x, 0, { duration: 0.2 }); }, [busy, x]);
  const fill = useTransform(x, [0, max], ["0%", "100%"]);
  const label = useTransform(x, [0, max * 0.6], [1, 0]);
  const fire = () => { animate(x, max, { duration: 0.15 }); onConfirm(); };
  return (
    <div ref={track} className={`relative h-[60px] overflow-hidden rounded-lg border border-line bg-sunken ${disabled && !busy ? "opacity-50" : ""}`}>
      <motion.div style={{ width: fill }} className="absolute inset-y-0 left-0 bg-brand/15" />
      <motion.span style={{ opacity: label }} className="pointer-events-none absolute inset-0 grid place-items-center text-body font-semibold text-fg-2">
        {busy ? "Waiting for the chain…" : `Slide to ${verb} ${amount}`}
      </motion.span>
      <motion.button type="button" role="slider" aria-valuemin={0} aria-valuemax={100} aria-valuenow={0} aria-label={`Authorise ${verb} of ${amount}`}
        disabled={disabled || busy} drag={disabled || busy ? false : "x"} dragConstraints={{ left: 0, right: max }} dragElastic={0} style={{ x }}
        onKeyDown={(e) => { if (!disabled && !busy && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); fire(); } }}
        onDragEnd={() => { if (x.get() > max * 0.85) fire(); else animate(x, 0, { type: "spring", stiffness: 420, damping: 32 }); }}
        className="absolute left-1 top-1 grid h-[50px] w-[52px] cursor-grab place-items-center rounded-md bg-brand text-brand-fg shadow-e1 active:cursor-grabbing">
        {busy ? <span className="h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <ChevronsRight className="h-6 w-6" />}
      </motion.button>
    </div>
  );
}
