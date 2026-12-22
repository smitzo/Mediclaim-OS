import Link from "next/link";
import { ArrowUpRight, Download, RotateCcw } from "lucide-react";
import { Brand } from "@/components/brand";
import type { ReactNode } from "react";
import { demoSample } from "@/lib/demo-sample";

export function DemoFrame({ children, onReset }: { children: ReactNode; onReset: () => void }) {
  return (
    <div className="demo-shell min-h-screen bg-[#f5f6fb] text-slate-950">
      <a href="#main-content" className="sr-only z-50 rounded-md bg-brand-700 px-4 py-3 text-sm text-white focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to demo</a>
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1504px] flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-3.5 sm:px-8">
          <Link href="/" aria-label="Mediclaim OS home" className="rounded-xl"><Brand tone="light" /></Link>
          <nav aria-label="Demo" className="flex flex-wrap items-center gap-5 text-sm">
            <button type="button" onClick={onReset} className="inline-flex min-h-9 items-center gap-1.5 rounded font-medium text-slate-700 hover:text-brand-700">
              <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" /> Start over
            </button>
            <Link href="/workspace" className="inline-flex min-h-9 items-center gap-1 rounded font-semibold text-brand-700 hover:underline">
              Open workspace <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
            </Link>
          </nav>
        </div>
      </header>
      <main id="main-content" tabIndex={-1} className="mx-auto max-w-[1504px] px-5 py-6 outline-none sm:px-8 sm:py-8">
        <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Sample claim</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-700">Compare a fictional three-page claim with the values taken from it. The results are prepared in advance, so nothing is uploaded.</p>
          </div>
          <a href={demoSample.pdfHref} download={demoSample.filename} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 self-start rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-800 hover:border-brand-400 hover:text-brand-700">
            <Download aria-hidden="true" className="h-4 w-4" /> Download sample PDF
          </a>
        </div>
        {children}
      </main>
    </div>
  );
}
