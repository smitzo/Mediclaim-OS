import { ClaimJob, ClaimPage, ClaimQuery, ClaimResponse, ClaimReview, ClaimSummary, getClaim, getClaimResult, getClaimReview, getClaimSummary, listClaims } from "./api";
import { claimState } from "./claim-format";
import { sampleClaims } from "./sample-claims";

/** Where the dashboard reads claims from: the API, or the bundled fictional samples. */
export type ClaimsSource = {
  list(query: ClaimQuery): Promise<ClaimPage>;
  summary(): Promise<ClaimSummary>;
  claim(jobId: string): Promise<ClaimJob>;
  result(jobId: string): Promise<ClaimResponse>;
  review(jobId: string): Promise<ClaimReview | null>;
};

export const apiSource: ClaimsSource = {
  list: listClaims, summary: getClaimSummary, claim: getClaim, result: getClaimResult, review: getClaimReview,
};

function sample(jobId: string) {
  const found = sampleClaims.find(({ job }) => job.job_id === jobId);
  if (!found) throw new Error("Sample claim not found.");
  return found;
}

/** Answers entirely in the browser; the demo session never reads or writes stored claims. */
export const sampleSource: ClaimsSource = {
  async list({ states, search, limit, offset }) {
    const term = search.toLowerCase();
    const found = sampleClaims.map(({ job }) => job).filter((job) =>
      (!states.length || states.includes(claimState(job))) && `${job.claim_id} ${job.filename}`.toLowerCase().includes(term));
    return { jobs: found.slice(offset, offset + limit), total: found.length };
  },
  async summary() {
    const states: ClaimSummary["states"] = {};
    for (const { job } of sampleClaims) states[claimState(job)] = (states[claimState(job)] ?? 0) + 1;
    return { total: sampleClaims.length, states };
  },
  async claim(jobId) { return sample(jobId).job; },
  async result(jobId) {
    const { result } = sample(jobId);
    if (!result) throw new Error("This claim has no result.");
    return structuredClone(result);
  },
  async review() { return null; },
};
