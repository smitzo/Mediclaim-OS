import {
  ClaimJob, ClaimOverview, ClaimPage, ClaimQuery, ClaimResponse, ClaimReview, ClaimSummary, ReviewUpdate,
  getClaim, getClaimOverview, getClaimResult, getClaimReview, getClaimSummary, listClaims, saveClaimReview,
} from "./api";
import { correctedData } from "./claim-export";
import { claimState } from "./claim-format";
import { findProblems, reviewProblem } from "./sample-checks";
import { SampleClaim, datedSampleClaims } from "./sample-claims";

/** Where the workspace reads and saves claims: the API, or fictional claims kept in this tab. */
export type ClaimsSource = {
  list(query: ClaimQuery): Promise<ClaimPage>;
  summary(): Promise<ClaimSummary>;
  overview(): Promise<ClaimOverview>;
  claim(jobId: string): Promise<ClaimJob>;
  result(jobId: string): Promise<ClaimResponse>;
  review(jobId: string): Promise<ClaimReview | null>;
  saveReview(jobId: string, review: ReviewUpdate): Promise<ClaimReview>;
  /** Present when the pages are drawn in the browser instead of read from a stored PDF. */
  sample?(jobId: string): SampleClaim;
};

export const apiSource: ClaimsSource = {
  list: listClaims, summary: getClaimSummary, overview: getClaimOverview, claim: getClaim, result: getClaimResult, review: getClaimReview, saveReview: saveClaimReview,
};

const DAYS = 14;
const localDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/** Each call starts from the original claims. Nothing here reaches the API or outlives the page. */
export function createSampleSource(now = new Date()): ClaimsSource {
  const claims = datedSampleClaims(now);
  const find = (jobId: string) => {
    const found = claims.find(({ job }) => job.job_id === jobId);
    if (!found) throw new Error("This claim is not in the demo workspace.");
    return found;
  };
  const count = () => {
    const states: ClaimSummary["states"] = {};
    for (const { job } of claims) states[claimState(job)] = (states[claimState(job)] ?? 0) + 1;
    return { total: claims.length, states };
  };
  return {
    async list({ states, search, limit, offset }) {
      const term = search.toLowerCase();
      const found = claims.map(({ job }) => job).filter((job) => (!states.length || states.includes(claimState(job))) && `${job.claim_id} ${job.filename}`.toLowerCase().includes(term));
      return { jobs: found.slice(offset, offset + limit).map((job) => ({ ...job })), total: found.length };
    },
    async summary() { return count(); },
    async overview() {
      const waiting = claims.filter(({ job }) => claimState(job) === "needs_review");
      const reasons = new Map<string, number>();
      for (const { result } of waiting) new Set(result?.validation_findings?.map(({ code }) => code)).forEach((code) => reasons.set(code, (reasons.get(code) ?? 0) + 1));
      const received = Array.from({ length: DAYS }, (_, index) => {
        const date = localDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (DAYS - 1 - index)));
        return { date, claims: claims.filter(({ job }) => localDate(new Date(job.created_at)) === date).length };
      });
      return {
        received, review_reasons: Array.from(reasons, ([code, claims]) => ({ code, claims })).sort((a, b) => b.claims - a.claims || a.code.localeCompare(b.code)),
        oldest_waiting: waiting.slice(-5).reverse().map(({ job }) => ({ ...job })),
      };
    },
    async claim(jobId) { return { ...find(jobId).job }; },
    async result(jobId) {
      const { result } = find(jobId);
      if (!result) throw new Error("This claim has no result.");
      return structuredClone(result);
    },
    async review(jobId) {
      const { review, job } = find(jobId);
      return structuredClone(review) ?? {
        version: 0, result_version: 1, job_id: jobId, tenant_id: job.tenant_id, status: "needs_review", notes: "", corrected_data: {}, acknowledged_findings: [], updated_at: job.updated_at,
      };
    },
    async saveReview(jobId, update) {
      const claim = find(jobId);
      const { expected_version, ...changes } = structuredClone(update);
      const review: ClaimReview = { ...changes, version: expected_version + 1, job_id: jobId, tenant_id: claim.job.tenant_id, reviewer: "you", updated_at: new Date().toISOString() };
      review.validation_findings = findProblems(correctedData(claim.result!, review));
      const problem = reviewProblem(claim.review?.status ?? "needs_review", review, review.validation_findings);
      if (problem) throw new Error(problem);
      review.acknowledged_findings = review.acknowledged_findings.filter((id) => review.validation_findings!.some((finding) => finding.id === id));
      const open = review.status === "needs_review";
      claim.review = review;
      claim.job = { ...claim.job, review_required: open, review_decision: review.status === "needs_review" ? null : review.status, updated_at: review.updated_at };
      return structuredClone(review);
    },
    sample: find,
  };
}
