"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, X } from "lucide-react";
import { ClaimJob, ClaimOverview, deleteClaim, retryClaim } from "@/lib/api";
import { AuthSession, signOutCompany } from "@/lib/auth";
import { canRetry, hasResult, plural } from "@/lib/claim-format";
import { claimCsvRow, claimJson, claimsCsv, downloadFile } from "@/lib/claim-export";
import { apiSource, createSampleSource } from "@/lib/claims-source";
import { Outcome, runAll } from "@/lib/pool";
import { BulkBar, BulkAction } from "./bulk-bar";
import { ClaimDetail } from "./claim-detail";
import { ClaimList } from "./claim-list";
import { Confirmation, ConfirmDialog } from "./confirm-dialog";
import { Overview } from "./overview";
import { Shell } from "./sidebar";
import { UploadPanel } from "./upload-panel";
import { useClaims } from "./use-claims";
import { Route, routeHash, useRoute } from "./use-route";

type Notice = { tone: "info" | "error"; text: string; details?: string[] };

function failures<R>(outcomes: Outcome<ClaimJob, R>[]): string[] {
  return outcomes.flatMap((outcome) => "error" in outcome ? [`${outcome.item.claim_id}: ${outcome.error}`] : []);
}

export function Dashboard({ session, onSignedOut }: { session: AuthSession; onSignedOut: () => void }) {
  const [source] = useState(() => session.demo ? createSampleSource() : apiSource);
  const canUpload = !session.demo && session.role !== "reviewer";
  const canDelete = !session.demo && session.role === "administrator";
  const canReview = session.demo || session.role !== "uploader";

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
  const { route, go } = useRoute(leaveReview, (next) => { if (next.view === "claims") claims.showStates(next.states); });
  const claims = useClaims(source, openJob, applyJobs, route.view === "claims" ? route.states : []);
  const setDirty = useCallback((value: boolean) => { dirty.current = value; }, []);

  const [overview, setOverview] = useState<ClaimOverview | null>(null);
  const [overviewError, setOverviewError] = useState("");
  const { view } = route;
  // Every list refresh also refreshes the overview while it is shown.
  useEffect(() => {
    if (view !== "overview" || !claims.completed) return;
    let current = true;
    source.overview().then((value) => { if (current) { setOverview(value); setOverviewError(""); } })
      .catch((exc) => { if (current) setOverviewError(exc instanceof Error ? exc.message : "The overview could not be loaded."); });
    return () => { current = false; };
  }, [source, view, claims.completed]);

  // A link, a reload or Back can name a claim that is not loaded yet.
  const claimId = route.view === "claim" ? route.id : null;
  const openId = openJob?.job_id;
  useEffect(() => {
    if (!claimId || claimId === openId) return;
    let current = true;
    source.claim(claimId).then((job) => { if (current) setOpenJob(job); }).catch((exc) => {
      if (!current) return;
      setNotice({ tone: "error", text: exc instanceof Error ? exc.message : "The claim could not be opened." });
      go({ view: "claims", states: [] });
    });
    return () => { current = false; };
  }, [source, claimId, openId, go]);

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

  function open(job: ClaimJob) {
    setOpenJob(job);
    go({ view: "claim", id: job.job_id });
  }
  const closeClaim = () => go({ view: "claims", states: claims.states });

  async function signOut() {
    if (session.demo && !session.tenantId) return onSignedOut();
    try {
      await signOutCompany();
      // The next person to sign in here must not start on this person's claim.
      window.history.replaceState(null, "", window.location.pathname);
      onSignedOut();
    }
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
    if (openJob && removed.has(openJob.job_id)) { dirty.current = false; setOpenJob(null); go({ view: "claims", states: claims.states }); }
    setNotice({ tone: failed.length ? "error" : "info", text: `${plural(removed.size, "claim")} deleted.`, details: failed });
    setBusy(null);
    claims.refresh();
  }

  async function exportClaims(jobs: ClaimJob[], format: "json" | "csv", single = false) {
    setBusy(format);
    // Only what goes into the file is kept: a full result, with its evidence, is many times larger.
    const convert = format === "csv" ? claimCsvRow : claimJson;
    const outcomes = await runAll(jobs, async (job) => {
      const [result, review] = await Promise.all([source.result(job.job_id), source.review(job.job_id)]);
      return convert({ job, result, review });
    });
    const failed = failures(outcomes);
    const exported = outcomes.flatMap((outcome) => "value" in outcome ? [outcome.value] : []);
    if (exported.length) {
      const name = single ? jobs[0].claim_id.replace(/[^\w.-]+/g, "-") : `claims-${new Date().toISOString().slice(0, 10)}`;
      if (format === "csv") downloadFile(`${name}.csv`, claimsCsv(exported as string[]), "text/csv;charset=utf-8");
      else downloadFile(`${name}.json`, `${JSON.stringify(single ? exported[0] : exported, null, 2)}\n`, "application/json");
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

  const current = routeHash(route.view === "claims" || route.view === "claim" ? { view: "claims", states: claims.states } : route);
  const shown = openJob && openJob.job_id === claimId ? openJob : null;
  return (
    <Shell session={session} summary={claims.summary} current={current} canUpload={canUpload} onGo={(next: Route) => { setNotice(null); go(next); }} onLeave={() => leaveReview(signOut)}>
      <div role={notice?.tone === "error" ? "alert" : "status"} className={notice ? "" : "sr-only"}>
        {notice ? (
          <div className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm leading-6 ${notice.tone === "error" ? "border-rose-200 bg-rose-50 text-rose-950" : "border-emerald-200 bg-emerald-50 text-emerald-950"}`}>
            {notice.tone === "error" ? <AlertCircle aria-hidden="true" className="mt-1 h-4 w-4 shrink-0" /> : null}
            <div className="min-w-0 flex-1">
              <p>{notice.text}{notice.details?.length ? ` ${plural(notice.details.length, "claim")} could not be processed:` : ""}</p>
              {notice.details?.length ? <ul className="mt-1 max-h-32 list-disc overflow-y-auto pl-5">{notice.details.map((item, index) => <li key={index} className="break-words">{item}</li>)}</ul> : null}
            </div>
            <button type="button" aria-label="Dismiss message" onClick={() => setNotice(null)} className="grid h-7 w-7 shrink-0 place-items-center rounded hover:bg-black/5"><X aria-hidden="true" className="h-4 w-4" /></button>
          </div>
        ) : null}
      </div>

      {view === "overview" ? <Overview summary={claims.summary} overview={overview} error={claims.error || overviewError} canUpload={canUpload} onGo={go} onOpen={open}
        intro={session.demo ? "These claims are fictional. Open a flagged one, compare it with its pages, correct it and approve it. Your changes stay in this tab." : undefined} /> : null}
      {/* Kept mounted so that uploads and their results survive a look at another view. */}
      {canUpload ? <div hidden={view !== "upload"} className="mx-auto max-w-2xl"><UploadPanel onUploaded={claims.refresh} onViewClaims={() => go({ view: "claims", states: [] })} /></div> : null}
      {view === "claims" ? (
        <ClaimList
          claims={claims} selected={selected} onSelect={setSelected} onOpen={open}
          onRetry={canUpload ? (job) => retry([job]) : undefined} canUpload={canUpload} retrying={busy === "retry"}
          bulkBar={<BulkBar jobs={Array.from(selected.values())} busy={busy} canRetry={canUpload} canDelete={canDelete} onAction={runBulk} onClear={() => setSelected(new Map())} />}
        />
      ) : null}
      {view === "claim" && !shown ? <p role="status" className="text-sm text-slate-700">Loading claim…</p> : null}
      {shown ? (
        <ClaimDetail
          key={shown.job_id} job={shown} source={source} canReview={canReview} sample={session.demo} exporting={busy === "json" || busy === "csv"}
          onExport={(format) => exportClaims([shown], format, true)} onClose={closeClaim} onDirtyChange={setDirty}
          onReviewed={(review) => { applyJobs([{ ...shown, review_required: review.status === "needs_review", review_decision: review.status === "needs_review" ? null : review.status }]); claims.refresh(); }}
        />
      ) : null}
      <ConfirmDialog confirmation={confirmation} onClose={() => setConfirmation(null)} />
    </Shell>
  );
}
