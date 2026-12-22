"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Info, LogOut, X } from "lucide-react";
import { BrandMark } from "@/components/brand";
import { ClaimJob, deleteClaim, retryClaim } from "@/lib/api";
import { AuthSession, signOutCompany } from "@/lib/auth";
import { canRetry, hasResult, plural } from "@/lib/claim-format";
import { ExportedClaim, claimJson, claimsCsv, downloadFile } from "@/lib/claim-export";
import { apiSource, sampleSource } from "@/lib/claims-source";
import { Outcome, runAll } from "@/lib/pool";
import { BulkBar, BulkAction } from "./bulk-bar";
import { ClaimDetail } from "./claim-detail";
import { ClaimList } from "./claim-list";
import { Confirmation, ConfirmDialog } from "./confirm-dialog";
import { UploadPanel } from "./upload-panel";
import { useClaims } from "./use-claims";

type Notice = { tone: "info" | "error"; text: string; details?: string[] };

function failures<R>(outcomes: Outcome<ClaimJob, R>[]): string[] {
  return outcomes.flatMap((outcome) => "error" in outcome ? [`${outcome.item.claim_id}: ${outcome.error}`] : []);
}

export function Dashboard({ session, onSignedOut }: { session: AuthSession; onSignedOut: () => void }) {
  const source = session.demo ? sampleSource : apiSource;
  const canUpload = !session.demo && session.role !== "reviewer";
  const canDelete = !session.demo && session.role === "administrator";
  const canReview = !session.demo && session.role !== "uploader";

  const [selected, setSelected] = useState<Map<string, ClaimJob>>(new Map());
  const [openJob, setOpenJob] = useState<ClaimJob | null>(null);
  const [busy, setBusy] = useState<BulkAction | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const dirty = useRef(false);

  // Fresh rows update what is selected or open, but never change the choice itself.
  const applyJobs = useCallback((jobs: ClaimJob[]) => {
    const fresh = new Map(jobs.map((job) => [job.job_id, job]));
    setOpenJob((current) => current && fresh.get(current.job_id) || current);
    setSelected((current) => new Map(Array.from(current, ([id, job]) => [id, fresh.get(id) ?? job])));
  }, []);
  const claims = useClaims(source, openJob, applyJobs);
  const setDirty = useCallback((value: boolean) => { dirty.current = value; }, []);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty.current) event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  function leaveReview(next: () => void) {
    const proceed = () => { dirty.current = false; next(); };
    if (!dirty.current) return proceed();
    setConfirmation({ title: "Discard unsaved changes?", body: "The corrections you made to this claim have not been saved.", action: "Discard changes", onConfirm: proceed });
  }

  async function signOut() {
    try { await signOutCompany(); onSignedOut(); }
    catch (exc) { setNotice({ tone: "error", text: exc instanceof Error ? exc.message : "Sign out failed." }); }
  }

  async function retry(jobs: ClaimJob[]) {
    setBusy("retry");
    const outcomes = await runAll(jobs, (job) => retryClaim(job.job_id));
    const failed = failures(outcomes);
    applyJobs(outcomes.flatMap((outcome) => "value" in outcome ? [outcome.value] : []));
    setNotice({ tone: failed.length ? "error" : "info", text: `${plural(jobs.length - failed.length, "claim")} queued again.`, details: failed });
    setBusy(null);
    claims.refresh();
  }

  async function remove(jobs: ClaimJob[]) {
    setBusy("delete");
    const outcomes = await runAll(jobs, (job) => deleteClaim(job.job_id));
    const failed = failures(outcomes);
    const removed = new Set(outcomes.flatMap((outcome) => "error" in outcome ? [] : [outcome.item.job_id]));
    setSelected((current) => new Map(Array.from(current).filter(([id]) => !removed.has(id))));
    if (openJob && removed.has(openJob.job_id)) { dirty.current = false; setOpenJob(null); }
    setNotice({ tone: failed.length ? "error" : "info", text: `${plural(removed.size, "claim")} deleted.`, details: failed });
    setBusy(null);
    claims.refresh();
  }

  async function exportClaims(jobs: ClaimJob[], format: "json" | "csv", single = false) {
    setBusy(format);
    const outcomes = await runAll(jobs, async (job): Promise<ExportedClaim> => {
      const [result, review] = await Promise.all([source.result(job.job_id), source.review(job.job_id)]);
      return { job, result, review };
    });
    const failed = failures(outcomes);
    const exported = outcomes.flatMap((outcome) => "value" in outcome ? [outcome.value] : []);
    if (exported.length) {
      const name = single ? exported[0].job.claim_id.replace(/[^\w.-]+/g, "-") : `claims-${new Date().toISOString().slice(0, 10)}`;
      if (format === "csv") downloadFile(`${name}.csv`, claimsCsv(exported), "text/csv;charset=utf-8");
      else downloadFile(`${name}.json`, `${JSON.stringify(single ? claimJson(exported[0]) : exported.map(claimJson), null, 2)}\n`, "application/json");
    }
    setNotice({ tone: failed.length ? "error" : "info", text: `${plural(exported.length, "claim")} exported.`, details: failed });
    setBusy(null);
  }

  function runBulk(action: BulkAction) {
    const jobs = Array.from(selected.values());
    if (action === "json" || action === "csv") return exportClaims(jobs.filter(hasResult), action);
    if (action === "retry") return retry(jobs.filter(canRetry));
    setConfirmation({
      title: `Delete ${plural(jobs.length, "claim")}?`, action: `Delete ${plural(jobs.length, "claim")}`,
      body: "The PDFs, extracted data and review decisions will be permanently deleted. This cannot be undone.", onConfirm: () => remove(jobs),
    });
  }

  return (
    <div className="workspace min-h-screen bg-[#f5f6fb] text-slate-950">
      <a href="#claims-heading" className="sr-only z-50 rounded-md bg-white px-4 py-3 text-sm font-medium focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to claims</a>
      <header className="landing-dark bg-[#0b1027] text-white">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-4 px-4 py-3.5 sm:px-8">
          <Link href="/" className="flex min-w-0 items-center gap-3 rounded-xl">
            <BrandMark className="h-9 w-9" />
            <span className="min-w-0"><span className="block text-sm font-semibold">Mediclaim OS</span><span className="block truncate text-xs text-white/70">{session.demo ? "Sample workspace" : session.companyName}</span></span>
          </Link>
          <div className="flex shrink-0 items-center gap-4 text-sm">
            <span className="hidden text-white/75 sm:inline">{session.username}{session.demo ? "" : ` · ${session.role}`}</span>
            <button type="button" onClick={() => leaveReview(signOut)} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/25 px-3.5 font-medium hover:bg-white/10"><LogOut aria-hidden="true" className="h-4 w-4" /> Sign out</button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] space-y-5 px-4 pb-10 pt-1 sm:px-8">
        {session.demo ? (
          <p className="flex items-start gap-2.5 mt-5 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm leading-6 text-brand-900">
            <Info aria-hidden="true" className="mt-1 h-4 w-4 shrink-0" />
            <span><strong className="font-semibold">Sample data, read-only.</strong> Every patient, hospital and policy here is fictional. To upload your own PDFs, sign out and create a workspace.</span>
          </p>
        ) : null}
        <div role={notice?.tone === "error" ? "alert" : "status"} className="!mt-0">
          {notice ? (
            <div className={`mt-5 flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm leading-6 ${notice.tone === "error" ? "border-rose-200 bg-rose-50 text-rose-950" : "border-emerald-200 bg-emerald-50 text-emerald-950"}`}>
              {notice.tone === "error" ? <AlertCircle aria-hidden="true" className="mt-1 h-4 w-4 shrink-0" /> : null}
              <div className="min-w-0 flex-1">
                <p>{notice.text}{notice.details?.length ? ` ${plural(notice.details.length, "claim")} could not be processed:` : ""}</p>
                {notice.details?.length ? <ul className="mt-1 max-h-32 list-disc overflow-y-auto pl-5">{notice.details.map((item, index) => <li key={index} className="break-words">{item}</li>)}</ul> : null}
              </div>
              <button type="button" aria-label="Dismiss message" onClick={() => setNotice(null)} className="grid h-7 w-7 shrink-0 place-items-center rounded hover:bg-black/5"><X aria-hidden="true" className="h-4 w-4" /></button>
            </div>
          ) : null}
        </div>

        <div className={canUpload ? "grid items-start gap-5 lg:grid-cols-[300px_minmax(0,1fr)]" : ""}>
          {canUpload ? <UploadPanel onUploaded={claims.refresh} /> : null}
          <ClaimList
            claims={claims} selected={selected} onSelect={setSelected} openId={openJob?.job_id ?? null}
            onOpen={(job) => { if (job.job_id !== openJob?.job_id) leaveReview(() => setOpenJob(job)); else document.getElementById("claim-heading")?.focus(); }}
            onRetry={canUpload ? (job) => retry([job]) : undefined} canUpload={canUpload} retrying={busy === "retry"}
            bulkBar={<BulkBar jobs={Array.from(selected.values())} busy={busy} canRetry={canUpload} canDelete={canDelete} onAction={runBulk} onClear={() => setSelected(new Map())} />}
          />
        </div>

        {openJob ? (
          <ClaimDetail
            key={openJob.job_id} job={openJob} source={source} canReview={canReview} sample={session.demo} exporting={busy === "json" || busy === "csv"}
            onExport={(format) => exportClaims([openJob], format, true)} onClose={() => leaveReview(() => setOpenJob(null))} onDirtyChange={setDirty}
            onReviewed={(review) => { applyJobs([{ ...openJob, review_required: review.status === "needs_review", review_decision: review.status === "needs_review" ? null : review.status }]); claims.refresh(); }}
          />
        ) : null}
      </main>
      <ConfirmDialog confirmation={confirmation} onClose={() => setConfirmation(null)} />
    </div>
  );
}
