import { Download, Loader2, RefreshCw, Trash2, X } from "lucide-react";
import { ClaimJob } from "@/lib/api";
import { canRetry as retryable, hasResult } from "@/lib/claim-format";

export type BulkAction = "json" | "csv" | "retry" | "delete";

export function BulkBar({ jobs, busy, canRetry, canDelete, onAction, onClear }: {
  jobs: ClaimJob[]; busy: BulkAction | null; canRetry: boolean; canDelete: boolean; onAction: (action: BulkAction) => void; onClear: () => void;
}) {
  if (!jobs.length) return null;
  const exportable = jobs.filter(hasResult).length;
  const retries = jobs.filter(retryable).length;
  const actions = [
    { id: "csv", label: `Export CSV (${exportable})`, icon: Download, count: exportable, show: true },
    { id: "json", label: `Export JSON (${exportable})`, icon: Download, count: exportable, show: true },
    { id: "retry", label: `Retry (${retries})`, icon: RefreshCw, count: retries, show: canRetry },
    { id: "delete", label: `Delete (${jobs.length})`, icon: Trash2, count: jobs.length, show: canDelete },
  ] as const;
  return (
    <div role="region" aria-label="Actions for selected claims" className="landing-dark flex flex-wrap items-center gap-2 bg-[#0d1330] px-5 py-3 text-sm text-white">
      <p role="status" className="mr-auto font-semibold">{jobs.length} selected</p>
      {actions.filter(({ show }) => show).map(({ id, label, icon: Icon, count }) => (
        <button key={id} type="button" disabled={busy !== null || !count} onClick={() => onAction(id)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-white/25 px-3 font-medium hover:bg-white/10 disabled:cursor-not-allowed disabled:border-white/10 disabled:text-white/50 disabled:hover:bg-transparent">
          {busy === id ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Icon aria-hidden="true" className="h-4 w-4" />} {label}
        </button>
      ))}
      <button type="button" onClick={onClear} disabled={busy !== null} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 font-medium text-[#d9d0ff] hover:bg-white/10"><X aria-hidden="true" className="h-4 w-4" /> Clear</button>
    </div>
  );
}
