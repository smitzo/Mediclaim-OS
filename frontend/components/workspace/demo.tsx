"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { AuthSession } from "@/lib/auth";
import { Dashboard } from "./dashboard";

/** No account behind it: an empty tenant means there is no server session to end. */
const visitor: AuthSession = { tenantId: "", companyName: "Demo workspace", username: "demo", role: "reviewer", demo: true };

export function DemoWorkspace() {
  const router = useRouter();
  // The claims are dated from now, which only the browser knows.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return ready ? <Dashboard session={visitor} onSignedOut={() => router.push("/")} /> : <main className="min-h-screen bg-[#f3f3f9]"><p role="status" className="sr-only">Opening the demo workspace…</p></main>;
}
