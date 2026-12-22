import { AlertTriangle } from "lucide-react";
import type { ReactNode } from "react";
import type { ClaimResponse, ValidationFinding } from "@/lib/api";
import { documentTypeLabel, formatMoney, formatPrintedDate, fullFieldLabel, getRecord, getText, humanize, sectionLabels } from "@/lib/claim-format";

/** "identity: extracted by text rules" -> "Patient and policy: extracted by text rules". */
function readableReason(reason: string): string {
  const [section, ...rest] = reason.split(": ");
  return rest.length && sectionLabels[section] ? `${sectionLabels[section]}: ${rest.join(": ")}` : reason;
}

function issues(result: ClaimResponse, findings: ValidationFinding[]): string[] {
  const quality = getRecord(result.processing_summary.quality);
  const reasons = Array.isArray(quality.review_reasons) ? quality.review_reasons.map(String).map(readableReason) : [];
  const checks = findings.map(({ code, fields, message }) => code === "required_field_missing" ? `Not found: ${fields.map(fullFieldLabel).join(", ")}`
    : code === "unsupported_field" ? `Not found in the PDF text: ${fields.map(fullFieldLabel).join(", ")}` : message);
  return Array.from(new Set([...result.errors, ...reasons, ...checks]));
}

function Block({ title, rows, children }: { title: string; rows: Array<[string, string]>; children?: ReactNode }) {
  return (
    <section aria-label={title} className="min-w-0">
      <h3 className="text-sm font-semibold">{title}</h3>
      <dl className="mt-2 divide-y divide-slate-100 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-4 py-2">
            <dt className="shrink-0 text-slate-600">{label}</dt>
            <dd className={`min-w-0 break-words text-right ${value ? "font-medium" : "text-slate-500"}`}>{value || "Not found"}</dd>
          </div>
        ))}
      </dl>
      {children}
    </section>
  );
}

export function ClaimSummary({ result, data, findings, open }: { result: ClaimResponse; data: Record<string, unknown>; findings: ValidationFinding[]; open: boolean }) {
  const identity = getRecord(data.identity);
  const stay = getRecord(data.discharge_summary);
  const bill = getRecord(data.itemized_bill);
  const charges = Array.isArray(bill.line_items) ? bill.line_items.map(getRecord) : [];
  const others = (Array.isArray(data.billing_documents) ? data.billing_documents.map(getRecord) : [])
    .filter((item) => JSON.stringify(item.source_pages) !== JSON.stringify(bill.source_pages));
  const problems = open ? issues(result, findings) : [];
  const money = (value: unknown) => value === null || value === undefined ? "" : formatMoney(value, bill.currency);

  return (
    <div className="mt-6">
      {problems.length ? (
        <div className="mb-6 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950">
          <p className="flex items-center gap-2 font-semibold"><AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0" /> Check before using this claim</p>
          <ul className="mt-1 max-h-48 list-disc overflow-y-auto pl-6">{problems.map((problem) => <li key={problem} className="break-words">{problem}</li>)}</ul>
        </div>
      ) : null}
      <div className="grid gap-x-10 gap-y-7 lg:grid-cols-3">
        <Block title={sectionLabels.identity} rows={[["Patient", getText(identity.patient_name)], ["Policy number", getText(identity.policy_number)], ["Insurer", getText(identity.insurance_provider)]]} />
        <Block title={sectionLabels.discharge_summary} rows={[
          ["Hospital", getText(stay.hospital_name)], ["Admitted", formatPrintedDate(stay.admission_date)], ["Discharged", formatPrintedDate(stay.discharge_date)],
          ["Diagnosis", getText(stay.final_diagnosis)], ["Doctor", getText(stay.attending_physician)],
        ]} />
        <Block title={sectionLabels.itemized_bill} rows={[
          ["Bill number", getText(bill.bill_number)], ["Total", money(bill.total_amount)], ["Paid by insurer", money(bill.insurance_payment)], ["Payable by patient", money(bill.patient_responsibility)],
        ]} />
      </div>

      {charges.length ? (
        <details className="mt-6 rounded-xl border border-slate-200" open={charges.length <= 6}>
          <summary className="cursor-pointer rounded-xl px-4 py-3 text-sm font-semibold">Charges ({charges.length})</summary>
          <div className="max-h-96 overflow-auto border-t border-slate-200">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-600"><tr><th scope="col" className="px-4 py-2 font-semibold">Description</th><th scope="col" className="px-3 py-2 text-right font-semibold">Quantity</th><th scope="col" className="px-4 py-2 text-right font-semibold">Amount</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {charges.map((charge, index) => <tr key={index}><td className="px-4 py-2">{getText(charge.description)}</td><td className="px-3 py-2 text-right tabular-nums">{getText(charge.quantity)}</td><td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{money(charge.amount)}</td></tr>)}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}
      {others.length ? (
        <div className="mt-6"><Block title="Other bills and receipts" rows={others.map((item, index) => [`${documentTypeLabel(item.document_type)} ${getText(item.bill_number) || index + 1}`, formatMoney(item.total_amount, item.currency ?? bill.currency)])} /></div>
      ) : null}
      <h3 className="mt-6 text-sm font-semibold">Pages in this PDF</h3>
      <ol className="mt-2 flex max-h-32 flex-wrap gap-2 overflow-y-auto text-xs">
        {result.page_classification.map((page) => <li key={String(page.page_number)} title={humanize(String(page.description ?? ""))} className="rounded-full bg-slate-100 px-3 py-1.5 text-slate-800">{Number(page.page_number) + 1}. {documentTypeLabel(page.document_type)}</li>)}
      </ol>
    </div>
  );
}
