import type { ClaimJob, ClaimState } from "@/lib/api";
import { claimState, claimStatusLabel } from "@/lib/claim-format";

const tones: Record<ClaimState, string> = {
  queued: "bg-slate-100 text-slate-700 ring-slate-200",
  processing: "bg-brand-50 text-brand-700 ring-brand-200",
  needs_review: "bg-amber-50 text-amber-900 ring-amber-300",
  succeeded: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  partial: "bg-orange-50 text-orange-900 ring-orange-200",
  failed: "bg-rose-50 text-rose-800 ring-rose-200",
};

export function StatusBadge({ job }: { job: ClaimJob }) {
  const label = claimStatusLabel(job);
  const tone = label === "Rejected" ? tones.failed : job.review_decision ? tones.succeeded : tones[claimState(job)];
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${tone}`}>{label}</span>;
}
