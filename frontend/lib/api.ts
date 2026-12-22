import { apiFetch, parseResponse } from "./http";

export type JobStatus = "queued" | "processing" | "succeeded" | "partial" | "failed";
/** What a claim shows as: a succeeded claim with open findings is "needs_review". */
export type ClaimState = JobStatus | "needs_review";

export type ClaimJob = {
  job_id: string;
  tenant_id: string;
  claim_id: string;
  filename: string;
  status: JobStatus;
  created_at: string;
  updated_at: string;
  page_count: number;
  file_size_bytes: number;
  retry_count?: number;
  error?: string | null;
  review_required?: boolean;
  review_decision?: "approved" | "rejected" | "corrected" | null;
  result_url?: string | null;
};

export type FieldEvidence = { source_page?: number | null; supporting_text?: string | null; verification: string; method: string; confidence: number | null };
export type ValidationFinding = { id: string; code: string; severity: string; fields: string[]; message: string };

export type ClaimResponse = {
  schema_version?: string;
  field_evidence?: Record<string, FieldEvidence>;
  validation_findings?: ValidationFinding[];
  claim_id: string;
  status: string;
  page_classification: Array<Record<string, unknown>>;
  extracted_data: Record<string, unknown>;
  errors: string[];
  processing_summary: Record<string, unknown>;
};

export type ReviewStatus = "needs_review" | "approved" | "rejected" | "corrected";

export type ClaimReview = {
  version: number;
  result_version: number;
  acknowledged_findings: string[];
  validation_findings?: ValidationFinding[];
  job_id: string;
  tenant_id: string;
  status: ReviewStatus;
  reviewer?: string | null;
  notes: string;
  corrected_data: Record<string, unknown>;
  /** For each corrected charge, the position of the extracted charge it came from; null if a person added it. */
  charge_sources?: Array<number | null> | null;
  updated_at: string;
};

export type ClaimQuery = { states: ClaimState[]; search: string; limit: number; offset: number };
export type ClaimPage = { jobs: ClaimJob[]; total: number };
export type ClaimSummary = { total: number; states: Partial<Record<ClaimState, number>> };
export type ClaimOverview = {
  /** One entry per day, oldest first, ending today. */
  received: Array<{ date: string; claims: number }>;
  review_reasons: Array<{ code: string; claims: number }>;
  oldest_waiting: ClaimJob[];
};
export type UploadLimits = { max_upload_bytes: number; max_pdf_pages: number; max_batch_files: number };
export type ReviewUpdate = Pick<ClaimReview, "status" | "notes" | "corrected_data" | "charge_sources" | "result_version" | "acknowledged_findings"> & { expected_version: number };

async function get<T>(path: string): Promise<T> {
  return parseResponse<T>(await apiFetch(path, { cache: "no-store" }));
}

const claimPath = (jobId: string) => `/api/claims/${encodeURIComponent(jobId)}`;

export async function listClaims({ states, search, limit, offset }: ClaimQuery): Promise<ClaimPage> {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  states.forEach((state) => params.append("state", state));
  if (search) params.set("q", search);
  const response = await apiFetch(`/api/claims?${params}`, { cache: "no-store" });
  const jobs = await parseResponse<ClaimJob[]>(response);
  const total = Number(response.headers.get("X-Total-Count") ?? NaN);
  return { jobs, total: Number.isFinite(total) ? total : offset + jobs.length };
}

export const getClaimSummary = () => get<ClaimSummary>("/api/claims/summary");
export const getClaimOverview = () => get<ClaimOverview>(`/api/claims/overview?timezone=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC")}`);
export const getUploadLimits = () => get<UploadLimits>("/api/limits");
export const getClaim = (jobId: string) => get<ClaimJob>(claimPath(jobId));
export const getClaimResult = (jobId: string) => get<ClaimResponse>(`${claimPath(jobId)}/result`);
export const getClaimReview = (jobId: string) => get<ClaimReview>(`${claimPath(jobId)}/review`);

export async function getClaimDocument(jobId: string, signal?: AbortSignal): Promise<Blob> {
  const response = await apiFetch(`${claimPath(jobId)}/document`, { cache: "no-store", signal });
  if (!response.ok) await parseResponse(response);
  return new Blob([await response.arrayBuffer()], { type: "application/pdf" });
}

/** The key makes a repeated upload of the same file return the first claim instead of creating another. */
export async function submitClaim(file: File, claimId: string, idempotencyKey: string): Promise<ClaimJob> {
  const form = new FormData();
  form.append("claim_id", claimId);
  form.append("file", file);
  const response = await apiFetch("/api/claims", { method: "POST", headers: { "Idempotency-Key": idempotencyKey }, body: form });
  return (await parseResponse<{ job: ClaimJob }>(response)).job;
}

export async function saveClaimReview(jobId: string, review: ReviewUpdate): Promise<ClaimReview> {
  const response = await apiFetch(`${claimPath(jobId)}/review`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(review),
  });
  return parseResponse<ClaimReview>(response);
}

export async function retryClaim(jobId: string): Promise<ClaimJob> {
  return parseResponse<ClaimJob>(await apiFetch(`${claimPath(jobId)}/retry`, { method: "POST" }));
}

export async function deleteClaim(jobId: string): Promise<void> {
  await parseResponse(await apiFetch(claimPath(jobId), { method: "DELETE" }));
}
