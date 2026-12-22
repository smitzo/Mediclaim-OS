"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, ChevronDown, Loader2, Play, RotateCcw, X } from "lucide-react";
import { findingLabels, formatMoney, getRecord, getText, plural } from "@/lib/claim-format";
import { runChecks } from "@/lib/sample-checks";
import { sampleClaims } from "@/lib/sample-claims";

const chosen = ["demo-ishaan-kapoor", "demo-mira-nair", "demo-dev-patel", "demo-ritika-bose", "demo-arjun-rao", "demo-priya-menon"];
const claims = chosen.map((id) => {
  const { job, result } = sampleClaims.find((claim) => claim.job.job_id === id)!;
  const data = result!.extracted_data;
  const bill = getRecord(data.itemized_bill);
  const checks = runChecks(data);
  return {
    id, checks, problems: checks.flatMap(({ findings }) => findings), pages: job.page_count,
    patient: getText(getRecord(data.identity).patient_name), hospital: getText(getRecord(data.discharge_summary).hospital_name), total: formatMoney(bill.total_amount, bill.currency), amount: Number(bill.total_amount),
  };
});
const flagged = claims.filter(({ problems }) => problems.length);
const sum = (list: typeof claims) => formatMoney(list.reduce((total, { amount }) => total + amount, 0), "INR");
const STEP_MS = 280;
const columns = "lg:grid-cols-[1.1fr_1.6fr_0.7fr_1.6fr_112px_20px]";

function Figure({ label, value, note }: { label: string; value: string; note: string }) {
  return <div className="px-5 py-4 sm:px-6"><dt className="text-sm text-slate-600">{label}</dt><dd className="mt-1 text-2xl font-semibold tracking-tight">{value}</dd><dd className="mt-0.5 text-xs text-slate-600">{note}</dd></div>;
}

/** Runs the claim checks on six fictional claims in the visitor's browser. */
export function ClaimCheck() {
  const [checked, setChecked] = useState(-1);
  const [open, setOpen] = useState<string | null>(null);
  const run = useRef(0);
  const done = checked === claims.length;
  const running = checked >= 0 && !done;
  useEffect(() => () => { run.current += 1; }, []);

  async function start() {
    const mine = ++run.current;
    setOpen(null);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (let count = reduced ? claims.length : 0; count <= claims.length; count += 1) {
      if (run.current !== mine) return;
      setChecked(count);
      if (count < claims.length) await new Promise((resolve) => window.setTimeout(resolve, STEP_MS));
    }
    setOpen(flagged[0].id);
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-950">
      <div className="flex flex-col gap-5 p-5 sm:p-7 md:flex-row md:items-center md:justify-between">
        <div className="max-w-xl">
          <h3 className="text-xl font-semibold tracking-tight sm:text-2xl">Check {claims.length} claims</h3>
          <p className="mt-1.5 text-sm leading-6 text-slate-600">The values are already extracted from fictional PDFs. This runs the checks that decide which claims a person needs to look at.</p>
        </div>
        <button type="button" onClick={start} disabled={running} className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-brand-700 px-6 text-sm font-semibold text-white transition-colors hover:bg-brand-800 disabled:opacity-80">
          {running ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : done ? <RotateCcw aria-hidden="true" className="h-4 w-4" /> : <Play aria-hidden="true" className="h-4 w-4" />}
          {running ? "Checking…" : done ? "Run again" : "Run the checks"}
        </button>
      </div>
      <div aria-hidden="true" className="h-1 bg-slate-100"><div className="h-full bg-brand-500 transition-[width] duration-200" style={{ width: `${(Math.max(0, checked) / claims.length) * 100}%` }} /></div>
      <dl className="grid divide-slate-200 border-b border-slate-200 max-sm:divide-y sm:grid-cols-3 sm:divide-x">
        <Figure label="Billed" value={sum(claims)} note={plural(claims.length, "claim")} />
        <Figure label="No problems found" value={done ? String(claims.length - flagged.length) : "–"} note={done ? `${sum(claims.filter(({ problems }) => !problems.length))} billed` : "After the checks"} />
        <Figure label="Needs review" value={done ? String(flagged.length) : "–"} note={done ? `${sum(flagged)} billed` : "After the checks"} />
      </dl>
      <p role="status" className="sr-only">{done ? `${flagged.length} of ${claims.length} claims need review.` : ""}</p>
      <ul className="divide-y divide-slate-200">
        {claims.map((claim, index) => {
          const ready = index < checked;
          const active = running && index === checked;
          const expanded = ready && open === claim.id;
          const problem = claim.problems[0];
          return (
            <li key={claim.id} className={expanded ? "bg-slate-50" : ""}>
              <button type="button" disabled={!ready} aria-expanded={ready ? expanded : undefined} aria-controls={expanded ? `check-${claim.id}` : undefined} onClick={() => setOpen(expanded ? null : claim.id)}
                className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-1.5 px-5 py-3.5 text-left text-sm enabled:hover:bg-slate-50 sm:px-7 ${columns}`}>
                <span className="truncate font-semibold">{claim.patient}</span>
                <span className="truncate text-slate-600 max-lg:order-3">{claim.hospital}</span>
                <span className="text-right font-semibold tabular-nums">{claim.total}</span>
                <span className={`max-lg:order-5 ${ready && problem ? "font-medium" : "text-slate-600"}`}>{ready ? problem ? findingLabels[problem.code] : "All checks passed" : active ? "Checking…" : ""}</span>
                <span className="max-lg:order-4 max-lg:justify-self-end">{ready ? <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${problem ? "bg-amber-50 text-amber-900 ring-amber-300" : "bg-emerald-50 text-emerald-800 ring-emerald-200"}`}>{problem ? "Needs review" : "Done"}</span> : <span className="inline-flex whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">Not checked</span>}</span>
                <ChevronDown aria-hidden="true" className={`hidden h-4 w-4 text-slate-500 transition-transform lg:block ${ready ? "" : "opacity-0"} ${expanded ? "rotate-180" : ""}`} />
              </button>
              {expanded ? (
                <div id={`check-${claim.id}`} className="grid gap-5 px-5 pb-6 pt-1 sm:px-7 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
                  <ul aria-label={`Checks for ${claim.patient}`} className="space-y-2.5">
                    {claim.checks.map(({ label, detail, findings }) => (
                      <li key={label} className="flex gap-3 text-sm leading-5">
                        <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full ${findings.length ? "bg-rose-100 text-rose-800" : "bg-emerald-100 text-emerald-800"}`}>{findings.length ? <X aria-hidden="true" className="h-3 w-3" /> : <Check aria-hidden="true" className="h-3 w-3" />}</span>
                        <span><span className="sr-only">{findings.length ? "Problem: " : "Passed: "}</span><strong className="font-semibold">{label}.</strong> <span className="text-slate-700">{detail}.</span></span>
                      </li>
                    ))}
                  </ul>
                  <div className="self-start rounded-xl border border-slate-200 bg-white p-4 text-sm leading-6">
                    <p className="text-slate-700">{problem ? "This claim waits until a reviewer has compared it with the PDF and saved a decision." : "Nothing is flagged. The values can be exported, and a reviewer can still open and correct them."}</p>
                    <Link href={`/demo#claim/${claim.id}`} className="mt-3 inline-flex items-center gap-1.5 rounded font-semibold text-brand-700 hover:underline">{problem ? "Review it in the demo" : "Open it in the demo"} <ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
