"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Download, Loader2 } from "lucide-react";
import { card, secondaryButton } from "@/components/ui";
import type { ClaimJob, ClaimResponse, ClaimReview } from "@/lib/api";
import { claimState, hasResult, isActive } from "@/lib/claim-format";
import { correctedData } from "@/lib/claim-export";
import type { ClaimsSource } from "@/lib/claims-source";
import { ClaimReviewForm } from "./claim-review";
import { ClaimSummary } from "./claim-summary";
import { StatusBadge } from "./status-badge";

const failureText: Record<string, string> = {
  "Processing deadline exceeded.": "Processing took too long and was stopped.",
  "Worker lease expired.": "Processing was interrupted.",
  "Processing failed.": "The PDF could not be processed.",
};

export function ClaimDetail({ job, source, canReview, sample, exporting, onExport, onClose, onDirtyChange, onReviewed }: {
  job: ClaimJob; source: ClaimsSource; canReview: boolean; sample: boolean; exporting: boolean;
  onExport: (format: "json" | "csv") => void; onClose: () => void; onDirtyChange: (dirty: boolean) => void; onReviewed: (review: ClaimReview) => void;
}) {
  const [loaded, setLoaded] = useState<{ result: ClaimResponse; review: ClaimReview | null } | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const finished = hasResult(job);

  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  // Only a new extraction reloads the result. Row refreshes while other claims run do not.
  useEffect(() => {
    let current = true;
    setLoaded(null);
    setError("");
    if (finished) {
      Promise.all([source.result(job.job_id), source.review(job.job_id)])
        .then(([result, review]) => { if (current) setLoaded({ result, review }); })
        .catch((exc) => { if (current) setError(exc instanceof Error ? exc.message : "The claim could not be loaded."); });
    }
    return () => { current = false; };
  }, [source, job.job_id, finished, job.retry_count, attempt]);

  return (
    <div>
      <button type="button" onClick={onClose} className="mb-3 inline-flex min-h-9 items-center gap-1.5 rounded text-sm font-semibold text-slate-700 hover:text-brand-700"><ArrowLeft aria-hidden="true" className="h-4 w-4" /> Back to claims</button>
    <section aria-labelledby="claim-heading" className={`${card} p-5 sm:p-6`}>
      <header className="flex flex-wrap items-start gap-3">
        <div className="mr-auto min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 id="claim-heading" ref={heading} tabIndex={-1} className="scroll-mt-4 break-words rounded text-xl font-semibold tracking-tight">{job.claim_id}</h1>
            <StatusBadge job={job} />
          </div>
          <p className="mt-1 break-words text-sm text-slate-600">{job.filename}</p>
        </div>
        {loaded ? <>
          <button type="button" disabled={exporting} onClick={() => onExport("csv")} className={secondaryButton}><Download aria-hidden="true" className="h-4 w-4" /> CSV</button>
          <button type="button" disabled={exporting} onClick={() => onExport("json")} className={secondaryButton}><Download aria-hidden="true" className="h-4 w-4" /> JSON</button>
        </> : null}
      </header>

      {isActive(job) ? <p role="status" className="mt-6 flex items-center gap-2.5 text-sm text-slate-700"><Loader2 aria-hidden="true" className="h-4 w-4 animate-spin text-brand-600" />{job.status === "queued" ? "Waiting to be processed." : "Reading the PDF."} The result opens here when it is ready.</p> : null}
      {job.status === "failed" ? <p className="mt-6 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-950">{failureText[job.error ?? ""] ?? job.error ?? failureText["Processing failed."]} {sample ? "" : "Retry the claim, or upload a clearer copy of the PDF."}</p> : null}
      {finished && !loaded && !error ? <p role="status" className="mt-6 flex items-center gap-2.5 text-sm text-slate-700"><Loader2 aria-hidden="true" className="h-4 w-4 animate-spin text-brand-600" />Loading claim…</p> : null}
      {error ? <div role="alert" className="mt-6 text-sm text-rose-900"><p>{error}</p><button type="button" onClick={() => setAttempt((value) => value + 1)} className={`${secondaryButton} mt-3`}>Try again</button></div> : null}

      {loaded ? <>
        <ClaimSummary result={loaded.result} data={correctedData(loaded.result, loaded.review)} findings={loaded.review?.version ? loaded.review.validation_findings ?? [] : loaded.result.validation_findings ?? []} open={claimState(job) !== "succeeded"} />
        {loaded.review ? (
          <ClaimReviewForm
            key={loaded.review.result_version} jobId={job.job_id} store={source} result={loaded.result} review={loaded.review} canReview={canReview} onDirtyChange={onDirtyChange}
            onSaved={(review) => { setLoaded((value) => value && { ...value, review }); onReviewed(review); }}
          />
        ) : null}
      </> : null}
    </section>
    </div>
  );
}
