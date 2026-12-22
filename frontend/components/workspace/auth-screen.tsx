"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AlertCircle, ArrowRight, Loader2 } from "lucide-react";
import { Brand } from "@/components/brand";
import { field, primaryButton, secondaryButton } from "@/components/ui";
import { AuthSession, registerCompany, signInCompany } from "@/lib/auth";
import { useSlow } from "./use-slow";

const demoEnabled = process.env.NEXT_PUBLIC_DEMO_ENABLED === "true";
type Mode = "signin" | "register";

export function AuthScreen({ notice, onSignedIn }: { notice: string; onSignedIn: (session: AuthSession) => void }) {
  const [mode, setMode] = useState<Mode>("signin");
  const [companyName, setCompanyName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState<"form" | "demo" | null>(null);
  const [error, setError] = useState("");
  const slow = useSlow(pending !== null);
  const registering = mode === "register";

  async function authenticate(kind: "form" | "demo", request: () => Promise<AuthSession>) {
    if (pending) return;
    setPending(kind);
    setError("");
    try { onSignedIn(await request()); }
    catch (exc) { setError(exc instanceof Error ? exc.message : "Sign-in failed. Try again."); setPending(null); }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    authenticate("form", () => registering ? registerCompany(companyName, username, password) : signInCompany(username, password));
  }

  const inputClass = `${field} mt-1.5 h-11`;
  return (
    <div className="workspace grid min-h-screen bg-white text-slate-950 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <aside className="landing-hero hidden flex-col justify-between p-12 text-white lg:flex">
        <Link href="/" aria-label="Mediclaim OS home" className="self-start rounded-xl"><Brand /></Link>
        <div className="max-w-md">
          <p className="text-4xl font-semibold leading-[1.1] tracking-[-0.035em]">Review each claim beside its PDF.</p>
          <p className="mt-5 leading-7 text-white/75">See where each value was found, correct what is wrong and record your decision.</p>
        </div>
        <p className="text-sm text-white/65">Each company sees only its own claims.</p>
      </aside>

      <main className="flex flex-col justify-center px-5 py-10 sm:px-10">
        <div className="mx-auto w-full max-w-[400px]">
          <Link href="/" aria-label="Mediclaim OS home" className="mb-10 inline-block rounded-xl lg:hidden"><Brand tone="light" /></Link>
          <h1 className="text-2xl font-semibold tracking-tight">{registering ? "Create a company workspace" : "Sign in to your workspace"}</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">{registering ? "You will be its administrator." : "Use the account your administrator gave you."}</p>

          {notice && !error ? <p role="status" className="mt-5 rounded-lg bg-brand-50 px-3 py-2.5 text-sm text-brand-800">{notice}</p> : null}

          <form className="mt-6 space-y-4" onSubmit={submit}>
            {registering ? (
              <label className="block text-sm font-medium text-slate-800">Company name
                <input required maxLength={256} value={companyName} onChange={(event) => setCompanyName(event.target.value)} className={inputClass} autoComplete="organization" />
              </label>
            ) : null}
            <label className="block text-sm font-medium text-slate-800">Username
              <input required maxLength={128} value={username} onChange={(event) => setUsername(event.target.value)} className={inputClass} autoComplete="username" autoCapitalize="none" spellCheck={false} />
            </label>
            <label className="block text-sm font-medium text-slate-800">Password
              <input required type="password" minLength={registering ? 8 : undefined} maxLength={1024} value={password} onChange={(event) => setPassword(event.target.value)} className={inputClass}
                autoComplete={registering ? "new-password" : "current-password"} aria-describedby={registering ? "password-hint" : undefined} />
              {registering ? <span id="password-hint" className="mt-1.5 block text-xs font-normal text-slate-600">At least 8 characters.</span> : null}
            </label>
            {error ? <p role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-900"><AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />{error}</p> : null}
            <button type="submit" disabled={pending !== null} className={`${primaryButton} h-11 w-full`}>
              {pending === "form" ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : null}
              {registering ? (pending === "form" ? "Creating workspace…" : "Create workspace") : (pending === "form" ? "Signing in…" : "Sign in")}
            </button>
          </form>

          <p className="mt-5 text-sm text-slate-600">
            {registering ? "Already have an account?" : "New company?"}{" "}
            <button type="button" disabled={pending !== null} onClick={() => { setMode(registering ? "signin" : "register"); setError(""); }} className="rounded font-semibold text-brand-700 underline underline-offset-4">
              {registering ? "Sign in" : "Create a workspace"}
            </button>
          </p>

          <div className="mt-8 border-t border-slate-200 pt-6">
            {demoEnabled ? <>
              <button type="button" disabled={pending !== null} onClick={() => authenticate("demo", () => signInCompany("demo", "demo"))} className={`${secondaryButton} h-11 w-full`}>
                {pending === "demo" ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : null}
                {pending === "demo" ? "Opening sample workspace…" : "Open sample workspace"}
              </button>
              <p className="mt-2.5 text-xs leading-5 text-slate-600">Fictional claims, read-only. You can also sign in with <strong>demo</strong> / <strong>demo</strong>.</p>
            </> : null}
            <Link href="/demo" className={`${demoEnabled ? "mt-4" : ""} inline-flex items-center gap-1.5 rounded text-sm font-semibold text-brand-700 hover:underline`}>
              See one sample claim without signing in <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          </div>
          <p role="status" className="mt-5 min-h-10 text-sm leading-5 text-slate-600">{slow ? "Still connecting. If the server was idle, starting it can take about a minute." : ""}</p>
        </div>
      </main>
    </div>
  );
}
