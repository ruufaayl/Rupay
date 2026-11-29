// Full-screen camera scanner for a till's QR. Works in iPhone Safari and Android Chrome (HTTPS + camera permission).
// The till's QR holds a link like https://<site>/wallet?pay=12; a bare request number also works.
import jsQR from "jsqr";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/** Read the payment request number from a scanned QR, or null if it isn't a Rupay request. */
export function requestIdFromQr(text: string): string | null {
  const t = text.trim();
  if (/^\d+$/.test(t)) return t;
  try { const id = new URL(t).searchParams.get("pay"); return id && /^\d+$/.test(id) ? id : null; } catch { return null; }
}

export function QrScanner({ onResult, onClose }: { onResult: (id: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [err, setErr] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const tick = () => {
      if (stopped) return;
      const v = video.current, c = canvas.current;
      if (v && c && v.readyState >= 2 && v.videoWidth) {
        const scale = Math.min(1, 640 / v.videoWidth);            // decode a downscaled frame: fast on phones
        c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale);
        const ctx = c.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(v, 0, 0, c.width, c.height);
        const code = jsQR(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: "dontInvert" });
        if (code?.data) {
          const id = requestIdFromQr(code.data);
          if (id) { stopped = true; navigator.vibrate?.(60); onResult(id); return; }
          setHint("That QR isn't a Rupay payment request.");
        }
      }
      raf = requestAnimationFrame(tick);
    };
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setErr("This browser can't open the camera. Use your phone's camera app on the QR instead."); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        raf = requestAnimationFrame(tick);
      } catch (e: any) {
        setErr(e?.name === "NotAllowedError" ? "Camera permission was refused. Allow camera access for this site in your browser settings, then try again."
          : "Couldn't open the camera. Type the request number instead.");
      }
    })();
    return () => { stopped = true; cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); };
  }, [onResult]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-white" role="dialog" aria-modal="true" aria-label="Scan the till's QR">
      <div className="flex items-center justify-between px-4 pb-3 pt-[max(env(safe-area-inset-top),12px)]">
        <p className="font-display text-title-3">Scan the till's QR</p>
        <button onClick={onClose} aria-label="Close scanner" className="grid h-10 w-10 place-items-center rounded-full bg-white/15"><X className="h-5 w-5" /></button>
      </div>
      <div className="relative flex-1 overflow-hidden">
        <video ref={video} playsInline muted autoPlay className="absolute inset-0 h-full w-full object-cover" />
        <div aria-hidden className="absolute left-1/2 top-1/2 h-64 w-64 -translate-x-1/2 -translate-y-1/2 rounded-2xl border-4 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
        <canvas ref={canvas} className="hidden" />
      </div>
      <div className="px-5 pb-[max(env(safe-area-inset-bottom),20px)] pt-4 text-center text-body-sm">
        {err ? <p className="text-white">{err}</p> : <p className="text-white">{hint ?? "Point the camera at the QR on the shop's till."}</p>}
      </div>
    </div>
  );
}
