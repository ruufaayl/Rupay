// Who is signed in: a demo account (local test chain) or a MetaMask account. Also a live block clock.
import type { Signer } from "ethers";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { LOCAL, PEOPLE, demoSigner, metaMaskSigner, readProvider, type Person } from "./chain";

interface Session { signer: Signer; address: string; person: Person | null; mode: "demo" | "metamask" }
interface Ctx { session: Session | null; ready: boolean; signInDemo: (key: string) => Promise<void>; signInMetaMask: () => Promise<void>; signOut: () => void }
const SessionCtx = createContext<Ctx | null>(null);
const KEY = "rupay-dapp.persona";

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const signInDemo = useCallback(async (key: string) => {
    const person = PEOPLE.find((p) => p.key === key);
    if (!person) return;
    const signer = demoSigner(person.index);
    setSession({ signer, address: await signer.getAddress(), person, mode: "demo" });
    try { localStorage.setItem(KEY, key); } catch { /* */ }
  }, []);
  const signInMetaMask = useCallback(async () => {
    const signer = await metaMaskSigner();
    const address = await signer.getAddress();
    const person = PEOPLE.find((p) => p.address.toLowerCase() === address.toLowerCase()) || null;
    setSession({ signer, address, person, mode: "metamask" });
  }, []);
  const signOut = useCallback(() => { setSession(null); try { localStorage.removeItem(KEY); } catch { /* */ } }, []);
  useEffect(() => {   // restore the saved demo account before any page decides the visitor is signed out
    let k: string | null = null; try { k = localStorage.getItem(KEY); } catch { /* */ }
    (k ? signInDemo(k) : Promise.resolve()).catch(() => undefined).finally(() => setReady(true));
  }, [signInDemo]);
  return <SessionCtx.Provider value={{ session, ready, signInDemo, signInMetaMask, signOut }}>{children}</SessionCtx.Provider>;
}
export const useSession = () => useContext(SessionCtx)!;

// One shared block clock for the whole app: polls the chain once a second and tells every listener when a new
// block arrives. (ethers' own "block" subscription can stop after React removes and re-adds listeners.)
let latestBlock = 0;
const blockListeners = new Set<(n: number) => void>();
let clock: number | undefined;
function startClock() {
  if (clock !== undefined) return;
  const tick = async () => {
    try { const n = await readProvider.getBlockNumber(); if (n !== latestBlock) { latestBlock = n; blockListeners.forEach((fn) => fn(n)); } }
    catch { /* chain not reachable yet: try again */ }
  };
  tick();
  clock = window.setInterval(tick, LOCAL ? 1000 : 4000);   // Sepolia makes a block about every 12 s
}

/** The latest block number; re-renders on every new block, so screens refresh from the chain. */
export function useBlock(): number {
  const [n, setN] = useState(latestBlock);
  useEffect(() => {
    startClock();
    blockListeners.add(setN);
    if (latestBlock) setN(latestBlock);
    return () => { blockListeners.delete(setN); };
  }, []);
  return n;
}

/** Run an async read whenever the deps or the block change. */
export function useChain<T>(fn: () => Promise<T>, deps: unknown[]): { data: T | undefined; error: unknown; loading: boolean } {
  const block = useBlock();
  const [state, setState] = useState<{ data: T | undefined; error: unknown; loading: boolean }>({ data: undefined, error: null, loading: true });
  const seq = useRef(0);
  useEffect(() => {
    const mine = ++seq.current;
    fn().then((data) => mine === seq.current && setState({ data, error: null, loading: false }))
      .catch((error) => mine === seq.current && setState((s) => ({ ...s, error, loading: false })));
  }, [block, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}
