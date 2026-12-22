/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef } from "react";
import { documentTypeLabel, fieldLabel, formatMoney, formatPrintedDate, getRecord, getText } from "@/lib/claim-format";
import type { SampleClaim } from "@/lib/sample-claims";

type Row = { label: string; value: string; path?: string; handwritten?: boolean };

function Page({ heading, rows, source, children }: { heading: string; rows: Row[]; source: string; children?: React.ReactNode }) {
  return (
    <div className="mx-auto min-h-[560px] max-w-[520px] border border-slate-200 bg-white p-7 text-[13px] text-slate-900 shadow-sm">
      <div className="flex items-baseline justify-between gap-4 border-b-2 border-slate-800 pb-3"><p className="text-base font-bold uppercase tracking-wide">{heading}</p><p className="text-[11px] text-slate-600">Fictional document</p></div>
      <dl className="mt-3">
        {rows.filter(({ value }) => value).map(({ label, value, path, handwritten }) => (
          <div key={label} className={`-mx-2 flex justify-between gap-6 rounded px-2 py-1.5 ${path && path === source ? "bg-brand-200 ring-2 ring-brand-600" : ""}`}>
            <dt className="text-slate-600">{label}</dt><dd className={`text-right ${handwritten ? "font-serif text-lg italic leading-5 text-blue-900" : "font-medium"}`}>{value}</dd>
          </div>
        ))}
      </dl>
      {children}
    </div>
  );
}

/** One page of a fictional claim, as the reviewer would see it in the PDF. */
export function SamplePage({ claim, page, source, onPage }: { claim: SampleClaim; page: number; source: string; onPage: (page: number) => void }) {
  const { result, printed, images } = claim;
  const view = useRef<HTMLDivElement>(null);
  useEffect(() => { view.current?.scrollTo(0, 0); }, [page]);
  if (!result) return null;
  const identity = getRecord(result.extracted_data.identity), stay = getRecord(result.extracted_data.discharge_summary), bill = getRecord(result.extracted_data.itemized_bill);
  const pages = images?.map(({ title }) => title) ?? ["Claim form", "Discharge summary", "Hospital bill"];
  const text = (section: string, data: Record<string, unknown>, name: string): Row => {
    const path = `${section}.${name}`;
    return { label: fieldLabel(path), value: /date/.test(name) ? formatPrintedDate(data[name]) : getText(data[name]), path };
  };
  const money = (name: string): Row => ({ label: fieldLabel(`itemized_bill.${name}`), value: bill[name] == null ? "" : formatMoney(bill[name], bill.currency), path: `itemized_bill.${name}` });
  const lines = [...(Array.isArray(bill.line_items) ? bill.line_items.map(getRecord) : []), ...(printed?.missedCharge ? [printed.missedCharge] : [])];

  return (
    <div>
      <div role="group" aria-label="Pages" className="flex flex-wrap gap-2">
        {pages.map((title, index) => <button key={title} type="button" aria-pressed={page === index + 1} onClick={() => onPage(index + 1)} className={`min-h-9 rounded-lg border px-3 text-sm font-medium ${page === index + 1 ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-white hover:border-brand-400"}`}>{index + 1}. {title}</button>)}
      </div>
      <div ref={view} tabIndex={0} role="region" aria-label={`${pages[page - 1]}, page ${page}`} className="mt-3 h-[420px] overflow-auto rounded-xl border border-slate-300 bg-slate-100 p-3 sm:h-[590px] sm:p-4">
        {images ? <img src={images[page - 1].src} width={952} height={1348} alt={`${images[page - 1].title} of the fictional claim`} className="mx-auto block h-auto w-full max-w-[640px] border border-slate-200 bg-white" />
          : page === 1 ? <Page heading="Claim form" source={source} rows={[
            text("identity", identity, "patient_name"),
            printed?.policyNumber ? { label: "Policy number", value: printed.policyNumber, handwritten: true } : text("identity", identity, "policy_number"),
            ...["insurance_provider", "date_of_birth", "gender", "contact_number", "email", "address", "id_number", "bank_name", "bank_account_number", "ifsc_routing_number"].map((name) => text("identity", identity, name)),
          ]} />
          : page === 2 ? <Page heading="Discharge summary" source={source} rows={[
            text("discharge_summary", stay, "hospital_name"),
            printed?.admissionDate ? { label: "Admission date", value: formatPrintedDate(printed.admissionDate), path: "discharge_summary.admission_date" } : text("discharge_summary", stay, "admission_date"),
            text("discharge_summary", stay, "discharge_date"),
            printed?.diagnosis ? { label: fieldLabel("discharge_summary.final_diagnosis"), value: printed.diagnosis, path: "discharge_summary.final_diagnosis" } : text("discharge_summary", stay, "final_diagnosis"),
            ...["attending_physician", "treatment_summary", "condition_at_discharge", "follow_up_instructions"].map((name) => text("discharge_summary", stay, name)),
          ]} />
          : <Page heading="Hospital bill" source={source} rows={["hospital_name", "patient_name", "bill_number", "bill_date"].map((name) => text("itemized_bill", bill, name))}>
            <table className="mt-4 w-full text-left">
              <thead className="border-y border-slate-300 text-[11px] text-slate-600"><tr><th className="py-1.5 font-semibold">Date</th><th className="py-1.5 font-semibold">Charge</th><th className="py-1.5 text-right font-semibold">Amount</th></tr></thead>
              <tbody>{lines.map((line, index) => <tr key={index} className={source.startsWith(`itemized_bill.line_items.${index}.`) ? "bg-brand-200" : "border-b border-slate-100"}><td className="whitespace-nowrap py-1.5 pr-3">{formatPrintedDate(line.date)}</td><td className="py-1.5">{getText(line.description)}</td><td className="whitespace-nowrap py-1.5 text-right">{formatMoney(line.amount, bill.currency)}</td></tr>)}</tbody>
            </table>
            <dl className="ml-auto mt-3 w-3/5 space-y-1">{["discount", "total_amount", "insurance_payment", "patient_responsibility"].map(money).filter(({ value }) => value && value !== "₹0").map(({ label, value, path }) => <div key={label} className={`-mx-2 flex justify-between gap-4 rounded px-2 py-0.5 ${path === source ? "bg-brand-200 ring-2 ring-brand-600" : ""} ${path === "itemized_bill.total_amount" ? "font-bold" : ""}`}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          </Page>}
      </div>
      {!images && result.page_classification.length > 3 ? <p className="mt-2 text-xs text-slate-600">Other pages in this file: {result.page_classification.map((item) => documentTypeLabel(item.document_type)).filter((label) => !["Claim form", "Discharge summary", "Itemised bill"].includes(label)).join(", ")}.</p> : null}
    </div>
  );
}
