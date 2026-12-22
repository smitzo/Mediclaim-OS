"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, CircleDashed, ClipboardCheck, FileWarning, Files, LayoutDashboard, LogOut, Menu, Plus, UploadCloud, X, type LucideIcon } from "lucide-react";
import { BrandMark } from "@/components/brand";
import type { ClaimState, ClaimSummary } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";
import { Route, routeHash } from "./use-route";

type Item = { label: string; icon: LucideIcon; route: Route; count?: number; tone?: "warn" | "danger" };

function navigation(states: ClaimSummary["states"], total: number): Item[] {
  const claims = (label: string, icon: LucideIcon, list: ClaimState[], tone?: Item["tone"]): Item => ({
    label, icon, tone, route: { view: "claims", states: list }, count: list.length ? list.reduce((sum, state) => sum + (states[state] ?? 0), 0) : total,
  });
  const active = claims("In progress", CircleDashed, ["queued", "processing"]);
  return [
    claims("All claims", Files, []), claims("Needs review", ClipboardCheck, ["needs_review"], "warn"), ...(active.count ? [active] : []),
    claims("Incomplete", FileWarning, ["partial"]), claims("Failed", AlertTriangle, ["failed"], "danger"), claims("Done", CheckCircle2, ["succeeded"]),
  ];
}

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-300";

function NavItem({ item, current, onGo }: { item: Item; current: string; onGo: (route: Route) => void }) {
  const { label, icon: Icon, route, count, tone } = item;
  const selected = current === routeHash(route);
  const alert = tone && count ? (tone === "warn" ? "bg-amber-300 text-amber-950" : "bg-rose-300 text-rose-950") : "text-white/60";
  function follow(event: MouseEvent) {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    onGo(route);
  }
  return (
    <a href={routeHash(route)} onClick={follow} aria-current={selected ? "page" : undefined}
      className={`relative flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors ${focus} ${selected ? "bg-white/10 text-white" : "text-white/75 hover:bg-white/[0.06] hover:text-white"}`}>
      {selected ? <span aria-hidden="true" className="absolute inset-y-2.5 -left-1 w-[3px] rounded-full bg-brand-300" /> : null}
      <Icon aria-hidden="true" className={`h-[18px] w-[18px] shrink-0 ${selected ? "text-brand-300" : ""}`} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== undefined ? <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${alert}`}>{count.toLocaleString("en-IN")}</span> : null}
    </a>
  );
}

type SidebarProps = {
  session: AuthSession; summary: ClaimSummary; current: string; canUpload: boolean; onGo: (route: Route) => void; onLeave: () => void;
};

function SidebarContent({ session, summary, current, canUpload, onGo, onLeave }: SidebarProps) {
  const accent = `flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-300 px-4 text-sm font-semibold text-ink-950 transition-colors hover:bg-brand-200 ${focus}`;
  return (
    <div className="flex h-full flex-col">
      <Link href="/" className={`flex items-center gap-3 rounded-xl px-1 ${focus}`}>
        <BrandMark className="h-9 w-9" />
        <span className="min-w-0"><span className="block truncate text-sm font-semibold">{session.demo ? "Demo workspace" : session.companyName}</span><span className="block text-xs text-white/60">Mediclaim OS</span></span>
      </Link>
      <div className="mt-6">
        {session.demo ? <Link href="/workspace#register" className={accent}><Plus aria-hidden="true" className="h-4 w-4" /> Create a workspace</Link>
          : canUpload ? <button type="button" onClick={() => onGo({ view: "upload" })} aria-current={current === "#upload" ? "page" : undefined} className={`${accent} w-full`}><UploadCloud aria-hidden="true" className="h-4 w-4" /> Upload claims</button> : null}
      </div>
      <nav aria-label="Workspace" className="-mx-1 mt-5 flex-1 space-y-1 overflow-y-auto px-1 pb-4">
        <NavItem item={{ label: "Overview", icon: LayoutDashboard, route: { view: "overview" } }} current={current} onGo={onGo} />
        <p className="px-3 pb-1 pt-5 text-xs font-semibold text-white/55">Claims</p>
        {navigation(summary.states, summary.total).map((item) => <NavItem key={item.label} item={item} current={current} onGo={onGo} />)}
      </nav>
      <div className="flex items-center gap-2 border-t border-white/10 pt-4">
        <span className="min-w-0 flex-1 px-1"><span className="block truncate text-sm font-medium">{session.demo ? "Fictional claims" : session.username}</span><span className="block truncate text-xs text-white/60">{session.demo ? "Resets on reload" : session.role.charAt(0).toUpperCase() + session.role.slice(1)}</span></span>
        <button type="button" onClick={onLeave} className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-medium text-white/80 hover:bg-white/10 hover:text-white ${focus}`}><LogOut aria-hidden="true" className="h-4 w-4" /> {session.demo ? "Exit" : "Sign out"}</button>
      </div>
    </div>
  );
}

export function Shell({ children, ...props }: SidebarProps & { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = menu.current; if (open) dialog?.showModal(); else dialog?.close(); }, [open]);
  const close = <T extends unknown[]>(action: (...args: T) => void) => (...args: T) => { setOpen(false); action(...args); };
  return (
    <div className="workspace min-h-screen bg-[#f3f3f9] text-slate-950 lg:grid lg:grid-cols-[256px_minmax(0,1fr)]">
      <a href="#main" onClick={(event) => { event.preventDefault(); document.getElementById("main")?.focus(); }} className="sr-only z-50 rounded-md bg-white px-4 py-3 text-sm font-medium focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to content</a>
      <aside className="hidden bg-ink-950 p-4 text-white lg:sticky lg:top-0 lg:block lg:h-screen"><SidebarContent {...props} /></aside>
      <header className="sticky top-0 z-20 flex items-center gap-3 bg-ink-950 px-4 py-2.5 text-white lg:hidden">
        <BrandMark className="h-8 w-8" />
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{props.session.demo ? "Demo workspace" : props.session.companyName}</span>
        <button type="button" onClick={() => setOpen(true)} aria-label="Open menu" className={`grid h-10 w-10 place-items-center rounded-lg hover:bg-white/10 ${focus}`}><Menu aria-hidden="true" className="h-5 w-5" /></button>
      </header>
      <dialog ref={menu} onClose={() => setOpen(false)} onClick={(event) => { if (event.target === event.currentTarget) setOpen(false); }} aria-label="Menu" className="m-0 h-dvh max-h-none w-[290px] max-w-[85vw] bg-ink-950 p-4 text-white backdrop:bg-black/50">
        {open ? <div className="flex h-full flex-col">
          <button type="button" onClick={() => setOpen(false)} aria-label="Close menu" className={`mb-2 ml-auto grid h-10 w-10 shrink-0 place-items-center rounded-lg hover:bg-white/10 ${focus}`}><X aria-hidden="true" className="h-5 w-5" /></button>
          <div className="min-h-0 flex-1"><SidebarContent {...props} onGo={close(props.onGo)} onLeave={close(props.onLeave)} /></div>
        </div> : null}
      </dialog>
      <main id="main" tabIndex={-1} className="mx-auto w-full min-w-0 max-w-[1320px] space-y-5 px-4 py-6 outline-none sm:px-8 sm:py-8">{children}</main>
    </div>
  );
}
