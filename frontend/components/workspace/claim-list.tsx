import { useEffect, useRef, type ReactNode } from "react";
import { RefreshCw, Search } from "lucide-react";
import { card, field, secondaryButton } from "@/components/ui";
import { ClaimJob } from "@/lib/api";
import { canRetry, claimStates, formatDateTime, stateLabels } from "@/lib/claim-format";
import { StatusBadge } from "./status-badge";
import { PAGE_SIZE, type useClaims } from "./use-claims";

const chip = "inline-flex min-h-9 items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition-colors";
const checkbox = "h-[18px] w-[18px] cursor-pointer rounded accent-brand-700";

function Checkbox({ label, checked, mixed = false, onChange }: { label: string; checked: boolean; mixed?: boolean; onChange: (checked: boolean) => void }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (input.current) input.current.indeterminate = mixed; }, [mixed]);
  return <label className="grid h-9 w-9 cursor-pointer place-items-center"><input ref={input} type="checkbox" aria-label={label} checked={checked} onChange={(event) => onChange(event.target.checked)} className={checkbox} /></label>;
}

export function ClaimList({ claims, selected, onSelect, openId, onOpen, onRetry, retrying, canUpload, bulkBar }: {
  claims: ReturnType<typeof useClaims>;
  selected: Map<string, ClaimJob>;
  onSelect: (selected: Map<string, ClaimJob>) => void;
  openId: string | null;
  onOpen: (job: ClaimJob) => void;
  onRetry?: (job: ClaimJob) => void;
  retrying: boolean;
  canUpload: boolean;
  bulkBar: ReactNode;
}) {
  const { list, summary, states, page } = claims;
  const jobs = list?.jobs ?? [];
  const total = list?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const onPage = jobs.filter((job) => selected.has(job.job_id)).length;
  const filtered = states.length > 0 || claims.searchText.trim() !== "";

  function select(targets: ClaimJob[], checked: boolean) {
    const next = new Map(selected);
    targets.forEach((job) => checked ? next.set(job.job_id, job) : next.delete(job.job_id));
    onSelect(next);
  }

  return (
    <section aria-labelledby="claims-heading" className={`${card} min-w-0 overflow-hidden`}>
      <div className="space-y-4 p-5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 id="claims-heading" tabIndex={-1} className="mr-auto text-xl font-semibold tracking-tight">Claims</h1>
          <label className="relative w-full sm:w-72">
            <span className="sr-only">Search claims</span>
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-500" />
            <input type="search" value={claims.searchText} onChange={(event) => claims.setSearchText(event.target.value)} maxLength={200} placeholder="Claim ID or file name" className={`${field} h-10 pl-9`} />
          </label>
          <button type="button" onClick={claims.refresh} disabled={claims.loading} aria-label="Refresh claims" className={`${secondaryButton} w-10 !px-0 max-sm:!hidden`}><RefreshCw aria-hidden="true" className="h-4 w-4" /></button>
        </div>
        <div role="group" aria-label="Filter by status. Choose any number." className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={!states.length} onClick={claims.clearStates} className={`${chip} ${!states.length ? "border-[#0d1330] bg-[#0d1330] text-white" : "border-slate-300 hover:border-brand-400 hover:bg-brand-50"}`}>All <span className="tabular-nums">{summary.total}</span></button>
          {claimStates.map((state) => {
            const on = states.includes(state);
            return <button key={state} type="button" aria-pressed={on} onClick={() => claims.toggleState(state)} className={`${chip} ${on ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 hover:border-brand-400 hover:bg-brand-50"}`}>{stateLabels[state]} <span className="tabular-nums">{summary.states[state] ?? 0}</span></button>;
          })}
        </div>
        {claims.error ? <p role="alert" className="text-sm text-rose-800">{list ? "The list may be out of date. " : ""}{claims.error}</p> : null}
      </div>
      {bulkBar}
      <div className="overflow-x-auto" aria-busy={claims.loading}>
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Claims, newest first</caption>
          <thead className="border-y border-slate-200 bg-slate-50 text-xs text-slate-600">
            <tr>
              <th scope="col" className="w-12 py-1 pl-3"><Checkbox label="Select every claim on this page" checked={jobs.length > 0 && onPage === jobs.length} mixed={onPage > 0 && onPage < jobs.length} onChange={(checked) => select(jobs, checked)} /></th>
              <th scope="col" className="px-2 py-3 font-semibold">Claim</th>
              <th scope="col" className="hidden px-3 py-3 font-semibold sm:table-cell">Status</th>
              <th scope="col" className="hidden px-3 py-3 text-right font-semibold md:table-cell">Pages</th>
              <th scope="col" className="hidden px-3 py-3 font-semibold md:table-cell">Updated</th>
              <th scope="col" className="py-3 pl-3 pr-5"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {jobs.map((job) => (
              <tr key={job.job_id} className={openId === job.job_id ? "bg-brand-50" : selected.has(job.job_id) ? "bg-brand-50/50" : "hover:bg-slate-50"}>
                <td className="py-1 pl-3"><Checkbox label={`Select claim ${job.claim_id}`} checked={selected.has(job.job_id)} onChange={(checked) => select([job], checked)} /></td>
                <th scope="row" className="w-full max-w-0 px-2 py-2.5 font-normal">
                  <span className="block truncate font-medium text-slate-950" title={job.claim_id}>{job.claim_id}</span>
                  <span className="block truncate text-xs text-slate-600" title={job.filename}>{job.filename}</span>
                  <span className="mt-1.5 block sm:hidden"><StatusBadge job={job} /></span>
                </th>
                <td className="hidden px-3 py-2.5 sm:table-cell"><StatusBadge job={job} /></td>
                <td className="hidden px-3 py-2.5 text-right tabular-nums text-slate-700 md:table-cell">{job.page_count}</td>
                <td className="hidden whitespace-nowrap px-3 py-2.5 text-slate-700 md:table-cell">{formatDateTime(job.updated_at)}</td>
                <td className="py-2.5 pl-3 pr-5">
                  <div className="flex justify-end gap-2">
                    {onRetry && canRetry(job) ? <button type="button" disabled={retrying} aria-label={`Retry claim ${job.claim_id}`} onClick={() => onRetry(job)} className={`${secondaryButton} !min-h-9 !px-3 max-sm:!hidden`}>Retry</button> : null}
                    <button type="button" aria-label={`Open claim ${job.claim_id}`} aria-expanded={openId === job.job_id} onClick={() => onOpen(job)} className={`${secondaryButton} !min-h-9 !px-3`}>Open</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!jobs.length ? (
          <p className="px-5 py-14 text-center text-sm leading-6 text-slate-600">
            {!list ? (claims.error ? "" : "Loading claims…") : filtered ? "No claims match these filters." : canUpload ? "No claims yet. Upload a PDF to create the first one." : "No claims yet."}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-3 text-sm text-slate-700">
        <p role="status">{total ? `${page * PAGE_SIZE + 1}–${Math.min((page + 1) * PAGE_SIZE, total)} of ${total}` : "0 claims"}</p>
        <div className="flex gap-2">
          <button type="button" onClick={() => claims.setPage(page - 1)} disabled={page === 0} className={`${secondaryButton} !min-h-9 !px-3`}>Previous</button>
          <button type="button" onClick={() => claims.setPage(page + 1)} disabled={page >= pages - 1} className={`${secondaryButton} !min-h-9 !px-3`}>Next</button>
        </div>
      </div>
    </section>
  );
}
