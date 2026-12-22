import { ArrowRight, type LucideIcon, CheckCircle2, ClipboardCheck, FileWarning, Inbox } from "lucide-react";
import { card, secondaryButton } from "@/components/ui";
import type { ClaimJob, ClaimOverview, ClaimSummary } from "@/lib/api";
import { findingLabels, humanize, plural } from "@/lib/claim-format";
import type { Route } from "./use-route";

const dayName = (date: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

export function waitingFor(created: string, now = Date.now()): string {
  const hours = Math.floor((now - new Date(created).getTime()) / 3_600_000);
  return hours < 1 ? "less than an hour" : hours < 24 ? plural(hours, "hour") : plural(Math.floor(hours / 24), "day");
}

function Figure({ label, value, note, icon: Icon, tone, onClick }: { label: string; value: number; note: string; icon: LucideIcon; tone: string; onClick?: () => void }) {
  const body = <>
    <span className="flex items-center justify-between gap-3 text-sm font-medium text-slate-600">{label}<Icon aria-hidden="true" className={`h-[18px] w-[18px] shrink-0 ${tone}`} /></span>
    <span className="mt-3 block text-3xl font-semibold tracking-tight">{value.toLocaleString("en-IN")}</span>
    <span className="mt-1 block text-sm text-slate-600">{note}</span>
  </>;
  return onClick ? <button type="button" onClick={onClick} className={`${card} p-4 text-left align-top sm:p-5 transition-colors hover:border-brand-400`}>{body}</button> : <div className={`${card} p-4 sm:p-5`}>{body}</div>;
}

function Received({ days }: { days: ClaimOverview["received"] }) {
  const top = Math.max(4, ...days.map((day) => day.claims + (day.claims % 2)));
  return (
    <figure aria-label="Claims received per day" className="mt-5">
      <div aria-hidden="true" className="relative flex h-40 items-end gap-0.5 border-b border-slate-300 pr-6 sm:gap-1.5">
        {[1, 0.5].map((part) => <span key={part} className="absolute inset-x-0 border-t border-slate-100" style={{ bottom: `${part * 100}%` }}><span className="absolute right-0 top-0.5 text-[11px] text-slate-500">{(top * part).toLocaleString("en-IN")}</span></span>)}
        {days.map(({ date, claims }, index) => (
          <span key={date} className="group relative flex h-full flex-1 items-end justify-center">
            <span className="block w-full max-w-6 rounded-t bg-brand-500 transition-colors group-hover:bg-brand-700" style={{ height: `${(claims / top) * 100}%` }} />
            <span className={`pointer-events-none absolute bottom-full z-10 mb-1 hidden whitespace-nowrap rounded-lg bg-ink-950 px-2.5 py-1.5 text-xs text-white shadow-lg group-hover:block ${index < 3 ? "left-0" : index > days.length - 4 ? "right-0" : ""}`}>{dayName(date, { day: "numeric", month: "short" })}: {plural(claims, "claim")}</span>
          </span>
        ))}
      </div>
      <div aria-hidden="true" className="mt-2 flex justify-between pr-6 text-xs text-slate-600"><span>{days[0] ? dayName(days[0].date, { day: "numeric", month: "short" }) : ""}</span><span>Today</span></div>
      <table className="sr-only"><caption>Claims received per day</caption><thead><tr><th scope="col">Day</th><th scope="col">Claims</th></tr></thead><tbody>{days.map(({ date, claims }) => <tr key={date}><th scope="row">{dayName(date, { dateStyle: "long" })}</th><td>{claims}</td></tr>)}</tbody></table>
    </figure>
  );
}

function Reasons({ reasons }: { reasons: ClaimOverview["review_reasons"] }) {
  const top = Math.max(1, ...reasons.map((reason) => reason.claims));
  if (!reasons.length) return <p className="mt-5 text-sm leading-6 text-slate-600">Nothing is flagged right now.</p>;
  return (
    <ul className="mt-5 space-y-3.5">
      {reasons.slice(0, 6).map(({ code, claims }) => (
        <li key={code} className="text-sm">
          <span className="flex justify-between gap-4"><span>{findingLabels[code] ?? humanize(code)}</span><span className="font-semibold tabular-nums">{claims}</span></span>
          <span aria-hidden="true" className="mt-1.5 block h-2 rounded-full bg-slate-100"><span className="block h-full rounded-full bg-brand-500" style={{ width: `${(claims / top) * 100}%` }} /></span>
        </li>
      ))}
    </ul>
  );
}

export function Overview({ summary, overview, error, canUpload = false, intro, title: Title = "h1", onGo, onOpen }: {
  summary: ClaimSummary; overview: ClaimOverview | null; error?: string; canUpload?: boolean; intro?: string; title?: "h1" | "h3"; onGo: (route: Route) => void; onOpen: (job: ClaimJob) => void;
}) {
  const Sub = Title === "h1" ? "h2" : "h4";
  const count = (state: keyof ClaimSummary["states"]) => summary.states[state] ?? 0;
  const received = overview?.received.reduce((sum, day) => sum + day.claims, 0) ?? 0;
  const oldest = overview?.oldest_waiting[0];
  const running = count("queued") + count("processing");
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Title className="text-2xl font-semibold tracking-tight">Overview</Title>
        {running ? <p className="text-sm text-slate-600">{plural(running, "claim")} being processed</p> : null}
      </div>
      {intro ? <p className="!mt-2 max-w-2xl text-sm leading-6 text-slate-700">{intro}</p> : null}
      {error ? <p role="alert" className="text-sm text-rose-800">{error}</p> : null}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Figure label="Needs review" value={count("needs_review")} note={oldest ? `Oldest waiting ${waitingFor(oldest.created_at)}` : "Nothing waiting"} icon={ClipboardCheck} tone="text-amber-600" onClick={() => onGo({ view: "claims", states: ["needs_review"] })} />
        <Figure label="Incomplete or failed" value={count("partial") + count("failed")} note="Some pages could not be read" icon={FileWarning} tone="text-rose-600" onClick={() => onGo({ view: "claims", states: ["partial", "failed"] })} />
        <Figure label="Done" value={count("succeeded")} note="Reviewed, or no problems found" icon={CheckCircle2} tone="text-emerald-600" onClick={() => onGo({ view: "claims", states: ["succeeded"] })} />
        <Figure label="Received" value={received} note="In the last 14 days" icon={Inbox} tone="text-brand-600" />
      </div>
      {overview && !summary.total ? (
        <section className={`${card} px-6 py-14 text-center`}>
          <Sub className="text-lg font-semibold">No claims yet</Sub>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate-600">{canUpload ? "Upload a claim PDF. Its values appear here for review when processing finishes." : "Claims appear here once someone in your company uploads them."}</p>
          {canUpload ? <button type="button" onClick={() => onGo({ view: "upload" })} className={`${secondaryButton} mt-5`}>Upload claims</button> : null}
        </section>
      ) : <>
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <section className={`${card} min-w-0 p-5`}><Sub className="font-semibold">Claims received per day</Sub>{overview ? <Received days={overview.received} /> : <div className="mt-5 h-48" />}</section>
          <section className={`${card} min-w-0 p-5`}><Sub className="font-semibold">Why claims need review</Sub>{overview ? <Reasons reasons={overview.review_reasons} /> : null}</section>
        </div>
        <section className={`${card} overflow-hidden`}>
          <div className="flex items-center justify-between gap-3 px-5 py-4">
            <Sub className="font-semibold">Waiting longest</Sub>
            {count("needs_review") ? <button type="button" onClick={() => onGo({ view: "claims", states: ["needs_review"] })} className="inline-flex min-h-8 items-center gap-1 rounded text-sm font-semibold text-brand-700 hover:underline">See all {count("needs_review")} <ArrowRight aria-hidden="true" className="h-4 w-4" /></button> : null}
          </div>
          {overview?.oldest_waiting.length ? (
            <ul className="divide-y divide-slate-100 border-t border-slate-200">
              {overview.oldest_waiting.map((job) => (
                <li key={job.job_id} className="flex items-center gap-4 px-5 py-3 text-sm">
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{job.claim_id}</span><span className="block truncate text-xs text-slate-600">{job.filename}</span></span>
                  <span className="shrink-0 text-slate-600">{waitingFor(job.created_at)}</span>
                  <button type="button" onClick={() => onOpen(job)} aria-label={`Review claim ${job.claim_id}`} className={`${secondaryButton} !min-h-9 !px-3`}>Review</button>
                </li>
              ))}
            </ul>
          ) : <p className="border-t border-slate-200 px-5 py-8 text-center text-sm text-slate-600">{overview ? "No claims are waiting for review." : "Loading…"}</p>}
        </section>
      </>}
    </div>
  );
}
