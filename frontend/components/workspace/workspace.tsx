"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { BrandMark } from "@/components/brand";
import { AuthSession, loadSession } from "@/lib/auth";
import { AuthScreen } from "./auth-screen";
import { Dashboard } from "./dashboard";
import { useSlow } from "./use-slow";

export function Workspace() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [checking, setChecking] = useState(true);
  const [ended, setEnded] = useState(false);
  const slow = useSlow(checking);

  useEffect(() => {
    let current = true;
    loadSession().then((value) => { if (current) { setSession(value); setChecking(false); } });
    return () => { current = false; };
  }, []);

  useEffect(() => {
    if (!session) return;
    const expired = () => { setSession(null); setEnded(true); };
    window.addEventListener("claimops:session-expired", expired);
    return () => window.removeEventListener("claimops:session-expired", expired);
  }, [session]);

  if (checking) {
    return (
      <main className="workspace grid min-h-screen place-items-center bg-[#f5f6fb] px-5 text-slate-700">
        <div role="status" className="flex max-w-sm flex-col items-center gap-4 text-center text-sm leading-6">
          <BrandMark />
          <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin text-brand-600" />
          {slow ? "The server was idle and is starting up. This can take about a minute." : "Opening your workspace…"}
        </div>
      </main>
    );
  }
  if (!session) return <AuthScreen notice={ended ? "Your session ended. Sign in again to continue." : ""} onSignedIn={(value) => { setEnded(false); setSession(value); }} />;
  return <Dashboard key={session.tenantId} session={session} onSignedOut={() => { setEnded(false); setSession(null); }} />;
}
