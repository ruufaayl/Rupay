import { Gauge, LogOut, Store, Wallet } from "lucide-react";
import type { ReactNode } from "react";
import { NavLink, Navigate, useLocation } from "react-router-dom";
import { cx, Dot, IconButton, Logo, Spinner } from "../ds/ui";
import { NETWORK_NAME, short } from "../lib/chain";
import { useBlock, useSession } from "../lib/session";

export function Shell({ children, wide }: { children: ReactNode; wide?: boolean }) {
  const { session, ready, signOut } = useSession();
  const block = useBlock();
  const loc = useLocation();
  if (!ready) return <div className="grid min-h-full place-items-center"><Spinner /></div>;
  // Not signed in: go to sign-in and come back here afterwards (keeps a QR payment link like /wallet?pay=7).
  if (!session) return <Navigate to={`/?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  const role = session.person?.role ?? "CUSTOMER";
  const links = [
    { to: "/wallet", label: "Wallet", icon: Wallet, show: role === "CUSTOMER" },
    { to: "/till", label: "Till", icon: Store, show: role === "MERCHANT" },
    { to: "/console", label: "Console", icon: Gauge, show: true },
  ].filter((l) => l.show);
  return (
    <div className="min-h-full bg-canvas">
      <header className="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur">
        <div className={cx("mx-auto flex h-14 items-center gap-2 px-4 sm:gap-3", wide ? "max-w-[1240px]" : "max-w-[1100px]")}>
          <Logo size={24} suffix="DApp" />
          <nav className="flex shrink-0 gap-1 sm:ml-2">
            {links.map((l) => (
              <NavLink key={l.to} to={l.to} aria-label={l.label} className={({ isActive }) => cx("flex h-9 items-center gap-2 rounded-md px-3 text-body-sm", isActive ? "bg-hover font-semibold text-fg" : "text-fg-2 hover:bg-hover")}>
                <l.icon className="h-4 w-4" aria-hidden /><span className="hidden sm:inline">{l.label}</span>
              </NavLink>
            ))}
          </nav>
          <span className="ml-auto hidden items-center gap-2 rounded-full border border-line px-3 py-1 text-caption text-fg-2 sm:flex">
            <Dot tone="success" pulse />{NETWORK_NAME} · block <span className="num font-semibold text-fg">{block}</span>
          </span>
          <span className="ml-auto min-w-0 text-right text-caption leading-tight sm:ml-0"><span className="block max-w-[140px] truncate font-semibold text-fg">{session.person?.name ?? "MetaMask"}</span><span className="ref text-fg-muted">{short(session.address)}</span></span>
          <IconButton label="Sign out" onClick={signOut}><LogOut className="h-4 w-4" /></IconButton>
        </div>
      </header>
      <main className={cx("mx-auto px-4 py-6", wide ? "max-w-[1240px]" : "max-w-[1100px]")}>{children}</main>
    </div>
  );
}
