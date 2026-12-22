import { useCallback, useEffect, useRef, useState } from "react";
import type { ClaimJob, ClaimPage, ClaimState, ClaimSummary } from "@/lib/api";
import { isActive } from "@/lib/claim-format";
import type { ClaimsSource } from "@/lib/claims-source";

export const PAGE_SIZE = 10;
const POLL_MS = 4000;
const MAX_POLL_MS = 30_000;

/**
 * One page of claims for the current filters, refreshed while any claim is
 * being processed. Refreshing replaces only the rows and counts: filters,
 * page, selection and the open claim belong to the caller and are never reset.
 */
export function useClaims(source: ClaimsSource, openJob: ClaimJob | null, onJobs: (jobs: ClaimJob[]) => void, initialStates: ClaimState[] = []) {
  const [states, setStates] = useState<ClaimState[]>(initialStates);
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [list, setList] = useState<ClaimPage | null>(null);
  const [summary, setSummary] = useState<ClaimSummary>({ total: 0, states: {} });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [completed, setCompleted] = useState(0);
  const latest = useRef(0);
  const failures = useRef(0);
  const open = useRef(openJob);
  const notify = useRef(onJobs);
  useEffect(() => { open.current = openJob; notify.current = onJobs; });

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = searchText.trim();
      if (next !== search) { setSearch(next); setPage(0); }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchText, search]);

  const refresh = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    try {
      const [found, counts] = await Promise.all([source.list({ states, search, limit: PAGE_SIZE, offset: page * PAGE_SIZE }), source.summary()]);
      const watched = open.current;
      const extra = watched && isActive(watched) && !found.jobs.some((job) => job.job_id === watched.job_id)
        ? await source.claim(watched.job_id).catch(() => null) : null;
      if (request !== latest.current) return;
      const lastPage = Math.max(0, Math.ceil(found.total / PAGE_SIZE) - 1);
      setSummary(counts);
      setError("");
      failures.current = 0;
      notify.current(extra ? [...found.jobs, extra] : found.jobs);
      // Claims may have been deleted or moved to another state since this page was chosen.
      if (page > lastPage) setPage(lastPage);
      else setList(found);
    } catch (exc) {
      if (request !== latest.current) return;
      failures.current += 1;
      setError(exc instanceof Error ? exc.message : "Claims could not be loaded.");
    }
    setLoading(false);
    setCompleted((value) => value + 1);
  }, [source, states, search, page]);

  useEffect(() => {
    refresh();
    // A response for the previous filters must not replace the new ones.
    return () => { latest.current += 1; };
  }, [refresh]);

  const active = (summary.states.queued ?? 0) + (summary.states.processing ?? 0) > 0;
  useEffect(() => {
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      if (!document.hidden && (active || failures.current)) {
        timer = window.setTimeout(refresh, Math.min(MAX_POLL_MS, POLL_MS * 2 ** failures.current));
      }
    };
    const onVisibility = () => { if (document.hidden) window.clearTimeout(timer); else refresh(); };
    schedule();
    document.addEventListener("visibilitychange", onVisibility);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", onVisibility); };
  }, [active, completed, refresh]);

  return {
    states, searchText, page, list, summary, loading, error, completed, refresh, setSearchText, setPage,
    toggleState(state: ClaimState) {
      setStates((current) => current.includes(state) ? current.filter((item) => item !== state) : [...current, state]);
      setPage(0);
    },
    showStates(next: ClaimState[]) {
      if (states.join() === next.join()) return; // Coming back from a claim keeps the page.
      setStates(next);
      setPage(0);
    },
  };
}
