import type { ClaimJob, ClaimResponse, ClaimReview } from "./api";
import { claimStatusLabel, getRecord, getText } from "./claim-format";

export type ExportedClaim = { job: ClaimJob; result: ClaimResponse; review: ClaimReview | null };

/** Extracted values with the reviewer's saved corrections applied. */
export function correctedData(result: ClaimResponse, review: ClaimReview | null): Record<string, unknown> {
  const data = structuredClone(result.extracted_data);
  for (const [section, changes] of Object.entries(review?.corrected_data ?? {})) data[section] = { ...getRecord(data[section]), ...getRecord(changes) };
  return data;
}

export function claimJson({ job, result, review }: ExportedClaim) {
  const reviewed = review && review.version > 0 ? review : null;
  const corrected = Boolean(reviewed && Object.keys(reviewed.corrected_data).length);
  return {
    ...result,
    filename: job.filename,
    extracted_data: correctedData(result, review),
    ...(corrected ? { original_extracted_data: result.extracted_data } : {}),
    review: reviewed && { status: reviewed.status, reviewer: reviewed.reviewer ?? null, notes: reviewed.notes, updated_at: reviewed.updated_at },
  };
}

const plainNumber = /^-?\d+(\.\d+)?$/;

/** Document text is untrusted: a leading = + - @ tab or CR would run as a formula in a spreadsheet. */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text) && !plainNumber.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

type Row = { job: ClaimJob; review: ClaimReview | null; identity: Record<string, unknown>; stay: Record<string, unknown>; bill: Record<string, unknown> };
const columns: Array<[string, (row: Row) => unknown]> = [
  ["Claim ID", ({ job }) => job.claim_id],
  ["File", ({ job }) => job.filename],
  ["Status", ({ job }) => claimStatusLabel(job)],
  ["Review decision", ({ review }) => review && review.version > 0 ? review.status.replaceAll("_", " ") : ""],
  ["Patient", ({ identity }) => getText(identity.patient_name)],
  ["Policy number", ({ identity }) => getText(identity.policy_number)],
  ["Insurer", ({ identity }) => getText(identity.insurance_provider)],
  ["Hospital", ({ stay, bill }) => getText(stay.hospital_name) || getText(bill.hospital_name)],
  ["Admitted", ({ stay }) => getText(stay.admission_date)],
  ["Discharged", ({ stay }) => getText(stay.discharge_date)],
  ["Diagnosis", ({ stay }) => getText(stay.final_diagnosis)],
  ["Bill number", ({ bill }) => getText(bill.bill_number)],
  ["Bill date", ({ bill }) => getText(bill.bill_date)],
  ["Currency", ({ bill }) => getText(bill.currency)],
  ["Total", ({ bill }) => getText(bill.total_amount)],
  ["Paid by insurer", ({ bill }) => getText(bill.insurance_payment)],
  ["Payable by patient", ({ bill }) => getText(bill.patient_responsibility)],
];

export function claimCsvRow({ job, result, review }: ExportedClaim): string {
  const data = correctedData(result, review);
  const row: Row = { job, review, identity: getRecord(data.identity), stay: getRecord(data.discharge_summary), bill: getRecord(data.itemized_bill) };
  return columns.map(([, read]) => csvCell(read(row))).join(",");
}

export function claimsCsv(rows: string[]): string {
  // The byte order mark makes Excel read names and the rupee sign as UTF-8.
  return `\uFEFF${[columns.map(([name]) => csvCell(name)).join(","), ...rows].join("\r\n")}\r\n`;
}

export function downloadFile(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Keep the object URL alive until the browser has started the download.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
