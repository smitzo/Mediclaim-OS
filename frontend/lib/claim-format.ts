import type { ClaimJob, ClaimState } from "./api";

export const stateLabels: Record<ClaimState, string> = {
  queued: "Queued",
  processing: "Processing",
  needs_review: "Needs review",
  succeeded: "Done",
  partial: "Incomplete",
  failed: "Failed",
};
export const claimStates: ClaimState[] = ["needs_review", "succeeded", "partial", "failed", "processing", "queued"];

export function claimState(job: ClaimJob): ClaimState {
  return job.status === "succeeded" && job.review_required ? "needs_review" : job.status;
}
/** A reviewed claim shows the decision, so a rejected claim never looks finished and fine. */
export function claimStatusLabel(job: ClaimJob): string {
  const state = claimState(job);
  return job.review_decision && (state === "succeeded" || state === "partial") ? humanize(job.review_decision) : stateLabels[state];
}
export const isActive = (job: ClaimJob) => job.status === "queued" || job.status === "processing";
export const hasResult = (job: ClaimJob) => job.status === "succeeded" || job.status === "partial";
export const canRetry = (job: ClaimJob) => job.status === "failed" || job.status === "partial";

export const sectionLabels: Record<string, string> = {
  identity: "Patient and policy",
  discharge_summary: "Hospital stay",
  itemized_bill: "Bill",
  billing_documents: "Other billing documents",
  classification: "Page sorting",
};

/** What each check found, as shown in charts and lists. */
export const findingLabels: Record<string, string> = {
  required_field_missing: "Required value missing",
  unsupported_field: "Value not found in the PDF",
  patient_mismatch: "Different patients",
  policy_mismatch: "Different policy numbers",
  ambiguous_date: "Unclear date",
  date_order: "Admission after discharge",
  invalid_bill_schema: "Unreadable bill amounts",
  line_sum_mismatch: "Charges do not match the subtotal",
  total_mismatch: "Charges do not match the total",
  duplicate_charge: "Charge listed twice",
  payment_mismatch: "Payments do not match the total",
  negative_amount: "Negative amount",
  suspicious_text: "Hidden or suspicious text",
};

const fieldLabels: Record<string, string> = {
  mrn: "Hospital record number",
  id_number: "ID number",
  ifsc_routing_number: "IFSC / routing number",
  swift_code: "SWIFT code",
  insurance_provider: "Insurer",
  insurance_payment: "Paid by insurer",
  patient_responsibility: "Payable by patient",
  advance_paid: "Advance paid",
  total_amount: "Total amount",
  line_items: "Charges",
  attending_physician: "Doctor",
  date_of_birth: "Date of birth",
};

export function humanize(value: string): string {
  const text = value.replaceAll("_", " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const listItems: Record<string, string> = { line_items: "Charge", discharge_medications: "Medicine", prescriptions: "Prescription", billing_documents: "Document" };

/** "itemized_bill.line_items.0.amount" -> "Charge 1: amount". The section is left to a heading. */
export function fieldLabel(path: string): string {
  const parts = path.split(".");
  if (parts[0] in sectionLabels) parts.shift();
  if (!parts.length) return sectionLabels[path] ?? humanize(path);
  const words: string[] = [];
  parts.forEach((part, index) => {
    if (/^\d+$/.test(part)) return;
    const position = parts[index + 1];
    if (position && /^\d+$/.test(position)) words.push(`${listItems[part] ?? humanize(part)} ${Number(position) + 1}`);
    else words.push(fieldLabels[part] ?? humanize(part));
  });
  if (words.length < 2) return words[0] ?? `Item ${Number(parts[0]) + 1}`;
  return `${words[0]}: ${words.slice(1).join(" ").toLowerCase()}`;
}

/** A field named with its section, for messages shown away from the form. */
export function fullFieldLabel(path: string): string {
  const section = sectionLabels[path.split(".")[0]];
  const label = fieldLabel(path);
  return section && section !== label ? `${label} (${section.toLowerCase()})` : label;
}

export function documentTypeLabel(type: unknown): string {
  const labels: Record<string, string> = {
    claim_forms: "Claim form", itemized_bill: "Itemised bill", cheque_or_bank_details: "Bank details", other: "Unrecognised page",
  };
  return labels[String(type)] ?? humanize(String(type ?? "page"));
}

/** Exact formatting: amounts are decimal strings and are never rounded through a float. */
export function formatMoney(value: unknown, currency: unknown): string {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(value ?? "").trim());
  if (!match) return "Not found";
  const [, sign, whole, cents = ""] = match;
  const code = typeof currency === "string" && /^[A-Z]{3}$/.test(currency) ? currency : "";
  const grouped = new Intl.NumberFormat(code === "INR" ? "en-IN" : "en-US").format(BigInt(whole));
  const amount = `${grouped}${/[1-9]/.test(cents) ? `.${cents.padEnd(2, "0")}` : ""}`;
  if (code === "INR") return `${sign}₹${amount}`;
  return code ? `${sign}${amount} ${code}` : `${sign}${amount} (currency not found)`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, "")} MB`;
}

export function formatDateTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

/** ISO dates get a readable form; anything else is shown as printed on the document. */
export function formatPrintedDate(value: unknown): string {
  const text = typeof value === "string" ? value : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const date = new Date(`${text}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? text : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(date);
}

export const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

export function getRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
export function getText(value: unknown): string {
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
}
