import type { ReviewStatus, ValidationFinding } from "./api";
import { claimSections, requiredFields } from "./claim-fields";
import { formatMoney, getRecord, getText } from "./claim-format";

/**
 * The checks the API runs on every claim (app/services/validation.py and review.py), applied in the
 * browser to the fictional claims. evaluation/validation_cases.json is run through both versions.
 * Only the search for each value in the PDF text is left out: these claims have no text to search.
 */
export type Check = { label: string; detail: string; findings: ValidationFinding[] };

/** These need a corrected value; the rest can be approved once a person has looked at them. */
const blocking = new Set(["required_field_missing", "invalid_bill_schema", "patient_mismatch", "policy_mismatch", "date_order", "total_mismatch", "line_sum_mismatch", "payment_mismatch", "negative_amount"]);

const finding = (code: string, fields: string[], message: string): ValidationFinding => ({ id: `${code}|${fields.join("|")}`, code, severity: "error", fields, message });
const isMissing = (value: unknown) => value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length);
const normalize = (value: unknown) => String(value ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** A sortable date, or null when it is unreadable. Numeric dates are day first, the API's default. */
function parseDate(value: unknown): string | null {
  const text = String(value).trim().replace(/[\sT]+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m)?$/i, "");
  const date = (year: string, month: number, day: number) => {
    const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const parsed = new Date(`${iso}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(iso) ? iso : null;
  };
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (iso) return date(iso[1], Number(iso[2]), Number(iso[3]));
  const named = /^(\d{1,2})[\s/-]+([a-z]{3,9})\.?[\s/,-]+(\d{4})$/i.exec(text);
  if (named) return date(named[3], months.indexOf(named[2].slice(0, 3).toLowerCase()) + 1, Number(named[1]));
  const numeric = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
  if (!numeric) return null;
  const [first, second] = [Number(numeric[1]), Number(numeric[2])];
  return first <= 12 && second > 12 ? date(numeric[3], first, second) : date(numeric[3], second, first);
}

/** Thrown when a bill holds something that is not an amount; the API refuses such a bill too. */
class UnreadableBill extends Error {}

/** Exact paise, so that sums never pick up floating-point error. */
function paise(value: unknown): number {
  let text = String(value ?? "").trim().replace(/^(?:rs\.?|inr|₹)\s*/i, "");
  if (/^-?(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d+)?$/.test(text)) text = text.replaceAll(",", "");
  const match = /^([+-]?)(\d{1,15})(?:\.(\d*))?$/.exec(text);
  if (!match) throw new UnreadableBill();
  const decimals = (match[3] ?? "").padEnd(3, "0");
  const amount = Number(match[2]) * 100 + Number(decimals.slice(0, 2)) + (decimals[2] >= "5" ? 1 : 0);
  return match[1] === "-" ? -amount : amount;
}
const optionalPaise = (value: unknown) => value === null || value === undefined ? null : paise(value);

const amountFields = ["subtotal", "tax", "discount", "total_amount", "insurance_payment", "advance_paid", "patient_responsibility"] as const;
type Amounts = Record<(typeof amountFields)[number], number | null>;
type Charge = { description: string; amount: number; key: string };

/** A bill with its amounts read. Creating one fails when any amount cannot be. */
class Bill {
  readonly amounts: Amounts;
  readonly charges: Charge[];

  constructor(data: Record<string, unknown>, private readonly path: string) {
    this.amounts = Object.fromEntries(amountFields.map((name) => [name, optionalPaise(data[name])])) as Amounts;
    this.charges = (Array.isArray(data.line_items) ? data.line_items : []).map(getRecord).map((line) => {
      const quantity = isMissing(line.quantity) ? null : Number(line.quantity);
      if (typeof line.description !== "string" || quantity !== null && !(quantity >= 0 && quantity < Infinity)) throw new UnreadableBill();
      const amount = paise(line.amount);
      return { description: line.description, amount, key: JSON.stringify([normalize(line.description), line.date ?? null, quantity, optionalPaise(line.unit_price), amount]) };
    });
  }

  private fields(...names: string[]) { return names.map((name) => `${this.path}.${name}`); }

  get sum() { return this.charges.reduce((total, { amount }) => total + amount, 0); }
  /** What the charges, tax and discount come to. */
  get expected() { return (this.amounts.subtotal ?? this.sum) + (this.amounts.tax ?? 0) - (this.amounts.discount ?? 0); }
  get repeated() { return this.charges.find(({ key }, index) => this.charges.findIndex((other) => other.key === key) !== index); }

  sums(): ValidationFinding[] {
    const { subtotal, total_amount: total } = this.amounts, found: ValidationFinding[] = [];
    if (this.charges.length && subtotal !== null && Math.abs(this.sum - subtotal) > 1) found.push(finding("line_sum_mismatch", this.fields("line_items", "subtotal"), "The charges do not add up to the subtotal."));
    if (this.charges.length && total !== null && Math.abs(this.expected - total) > 1) found.push(finding("total_mismatch", this.fields("total_amount", "line_items"), "The charges, tax and discount do not add up to the bill total."));
    if (Object.values(this.amounts).some((amount) => amount !== null && amount < 0)) found.push(finding("negative_amount", [this.path], "The bill contains a negative amount."));
    return found;
  }

  repeats(): ValidationFinding[] {
    return this.repeated ? [finding("duplicate_charge", this.fields("line_items"), "The same charge is listed more than once.")] : [];
  }

  payments(): ValidationFinding[] {
    const { total_amount: total, insurance_payment: insurer, advance_paid: advance, patient_responsibility: patient } = this.amounts;
    if (total === null || insurer === null || patient === null || Math.abs(total - insurer - (advance ?? 0) - patient) <= 1) return [];
    return [finding("payment_mismatch", this.fields("total_amount", "insurance_payment", "advance_paid", "patient_responsibility"), "The insurer payment, advance and patient share do not add up to the total.")];
  }
}

type ReadBill = { bill: Bill | null; findings: ValidationFinding[] };
function readBill(data: Record<string, unknown>, path: string): ReadBill {
  if (!Object.keys(data).length) return { bill: null, findings: [] };
  try { return { bill: new Bill(data, path), findings: [] }; }
  catch (error) {
    if (!(error instanceof UnreadableBill)) throw error;
    return { bill: null, findings: [finding("invalid_bill_schema", [path], "Some bill amounts could not be read as numbers.")] };
  }
}

/** Every bill once: the main one is listed among the billing documents too. */
function readBills(data: Record<string, unknown>): ReadBill[] {
  const main = getRecord(data.itemized_bill), pages = JSON.stringify(main.source_pages ?? []);
  const documents = Array.isArray(data.billing_documents) ? data.billing_documents.map(getRecord) : [];
  return [readBill(main, "itemized_bill"), ...documents.flatMap((document, index) => pages !== "[]" && JSON.stringify(document.source_pages) === pages ? [] : [readBill(document, `billing_documents.${index}`)])];
}

function patientFindings(data: Record<string, unknown>): ValidationFinding[] {
  const found: ValidationFinding[] = [];
  const names = [data.identity, data.itemized_bill].map((section) => getRecord(section).patient_name);
  if (names.every(Boolean) && normalize(names[0]) !== normalize(names[1])) found.push(finding("patient_mismatch", ["identity.patient_name", "itemized_bill.patient_name"], "The patient name differs between documents."));
  const policies = Object.entries(data).map(([section, values]) => [section, getRecord(values).policy_number] as const).filter(([, number]) => number);
  if (new Set(policies.map(([, number]) => normalize(number))).size > 1) found.push(finding("policy_mismatch", policies.map(([section]) => `${section}.policy_number`), "The policy number differs between documents."));
  return found;
}

function dateFindings(data: Record<string, unknown>): ValidationFinding[] {
  const found: ValidationFinding[] = [];
  const [admitted, discharged] = ["discharge_summary.admission_date", "discharge_summary.discharge_date", "itemized_bill.bill_date"].map((path) => {
    const [section, name] = path.split(".");
    const value = getRecord(data[section])[name];
    if (!value) return null;
    const date = parseDate(value);
    if (!date) found.push(finding("ambiguous_date", [path], "This date can be read in more than one way, or not at all."));
    return date;
  });
  if (admitted && discharged && admitted > discharged) found.push(finding("date_order", ["discharge_summary.admission_date", "discharge_summary.discharge_date"], "Admission is after discharge."));
  return found;
}

export function runChecks(data: Record<string, unknown>): Check[] {
  const missing = claimSections.flatMap((section) => requiredFields[section].filter((name) => isMissing(getRecord(data[section])[name])).map((name) => finding("required_field_missing", [`${section}.${name}`], "Required field is missing.")));
  const patient = patientFindings(data), dates = dateFindings(data), bills = readBills(data);
  const readable = bills.flatMap(({ bill }) => bill ?? []);
  const sums = [...bills.flatMap(({ findings }) => findings), ...readable.flatMap((bill) => bill.sums())];
  const repeats = readable.flatMap((bill) => bill.repeats()), payments = readable.flatMap((bill) => bill.payments());
  const main = bills[0].bill, total = main?.amounts.total_amount ?? null;
  const currency = getRecord(data.itemized_bill).currency;
  const money = (value: number) => formatMoney((value / 100).toFixed(2), currency);
  const names = [data.identity, data.itemized_bill].map((section) => getText(getRecord(section).patient_name));
  const problem = (findings: ValidationFinding[]) => findings[0].message.replace(/\.$/, "");

  return [
    { label: "Required values", detail: missing.length ? "A required value was not found" : "All present", findings: missing },
    { label: "Patient", detail: !patient.length ? "Same name on the claim form and the bill" : patient[0].code === "patient_mismatch" ? `“${names[0]}” on the form, “${names[1]}” on the bill` : problem(patient), findings: patient },
    { label: "Stay dates", detail: dates.length ? problem(dates) : "Admission is before discharge", findings: dates },
    { label: "Bill total", detail: !sums.length ? total === null ? "No total to compare" : `The charges add up to ${money(total)}` : sums[0].id.startsWith("total_mismatch|itemized_bill") && main && total !== null ? `The charges add up to ${money(main.expected)}, the bill says ${money(total)}` : problem(sums), findings: sums },
    { label: "Repeated charges", detail: !repeats.length ? "None" : main?.repeated ? `“${main.repeated.description}” is listed twice` : problem(repeats), findings: repeats },
    { label: "Payments", detail: payments.length ? "Insurer and patient shares do not match the total" : "Insurer and patient shares match the total", findings: payments },
  ];
}

export const findProblems = (data: Record<string, unknown>) => runChecks(data).flatMap((check) => check.findings);

/** Why a claim cannot be approved yet, or an empty string. */
export function approvalProblem(findings: ValidationFinding[], acknowledged: string[], notes: string): string {
  if (findings.some(({ code }) => blocking.has(code))) return "Correct the missing or conflicting values before approving.";
  if (findings.length && (!notes.trim() || findings.some(({ id }) => !acknowledged.includes(id)))) return "Tick each remaining problem and add a note before approving.";
  return "";
}

type Decision = { status: ReviewStatus; acknowledged_findings: string[]; notes: string; corrected_data: Record<string, unknown> };
/** Why the API would refuse to save this review, or an empty string. */
export function reviewProblem(previous: ReviewStatus, review: Decision, findings: ValidationFinding[]): string {
  if ((previous === "approved" || previous === "rejected") && review.status !== previous && review.status !== "needs_review") return "Reopen a completed review before changing its decision.";
  if ("itemized_bill" in review.corrected_data && findings.some(({ code }) => code === "invalid_bill_schema")) return "Corrections do not match the result schema.";
  if (review.status === "approved") return approvalProblem(findings, review.acknowledged_findings, review.notes);
  if (review.status === "corrected" && !Object.keys(review.corrected_data).length) return "Corrected status requires field corrections.";
  return "";
}
