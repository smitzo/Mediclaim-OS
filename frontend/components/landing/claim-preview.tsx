import Image from "next/image";
import { CheckCircle2 } from "lucide-react";
import fixture from "@/public/demo/sample-claim.json";
import { formatMoney, formatPrintedDate } from "@/lib/claim-format";

const { identity, discharge_summary: stay, itemized_bill: bill } = fixture.result.extracted_data;

const rows: Array<{ label: string; value: string; page: number; linked?: boolean }> = [
  { label: "Patient", value: identity.patient_name, page: 1 },
  { label: "Policy", value: identity.policy_number, page: 1 },
  { label: "Hospital", value: stay.hospital_name, page: 2 },
  { label: "Stay", value: `${formatPrintedDate(stay.admission_date).replace(/ \d{4}$/, "")} – ${formatPrintedDate(stay.discharge_date)}`, page: 2 },
  { label: "Diagnosis", value: stay.final_diagnosis, page: 2 },
  { label: "Total billed", value: formatMoney(bill.total_amount, bill.currency), page: 3, linked: true },
];

/** Page 3 of the sample PDF with its printed total outlined. Positions are percentages of the page image. */
function BillPage() {
  return (
    <div className="relative">
      <Image src="/demo/page-3.png" alt="" width={952} height={1348} sizes="(max-width: 1023px) 90vw, 440px" className="block w-full" priority />
      <span className="landing-mark absolute rounded-[5px] border-2 border-[#5b45c4] bg-[#c9bbff]/35" style={{ left: "46.5%", top: "74.6%", width: "37%", height: "3.4%" }} />
    </div>
  );
}

function Record() {
  return (
    <div className="rounded-2xl bg-white p-4 text-slate-950 shadow-[0_30px_80px_rgba(3,5,18,0.55)] ring-1 ring-black/5 sm:p-5">
      <div className="flex items-baseline justify-between gap-3 border-b border-slate-200 pb-3">
        <p className="font-semibold tracking-tight">Sample claim</p>
        <p className="text-xs text-slate-600">Found on</p>
      </div>
      <dl className="divide-y divide-slate-100">
        {rows.map(({ label, value, page, linked }) => (
          <div key={label} className={`flex items-center gap-3 py-2.5 text-sm ${linked ? "-mx-2 mt-1 rounded-lg border-t-0 bg-[#ece6ff] px-2" : ""}`}>
            <dt className="w-[76px] shrink-0 text-slate-600">{label}</dt>
            <dd className={`min-w-0 flex-1 truncate ${linked ? "text-base font-semibold text-[#3b2a8c]" : "font-medium"}`}>{value}</dd>
            <dd className={`shrink-0 text-xs font-semibold ${linked ? "text-[#3b2a8c]" : "text-[#5b45c4]"}`}>Page {page}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Check() {
  return (
    <p className="flex items-center gap-2.5 rounded-xl bg-[#e9fbf3] px-4 py-3 text-sm font-semibold text-emerald-950 shadow-[0_20px_50px_rgba(3,5,18,0.45)]">
      <CheckCircle2 aria-hidden="true" className="h-5 w-5 shrink-0 text-emerald-700" /> The {bill.line_items.length} charges add up
    </p>
  );
}

/** The sample claim beside its bill: the extracted total and the place it is printed. */
export function ClaimPreview() {
  return (
    <div role="img" aria-label="Product preview: values extracted from a fictional claim, each with its page number, beside the hospital bill where the total is printed">
      <div className="relative hidden pb-[86%] sm:block">
        <div className="absolute left-0 top-0 w-[61%] overflow-hidden rounded-xl bg-white shadow-[0_40px_100px_-10px_rgba(90,60,190,0.5)]"><BillPage /></div>
        <div className="absolute right-0 top-[7%] w-[56%]"><Record /></div>
        {/* Runs from the outlined total to the check beside it. */}
        <span className="absolute left-[51.2%] top-[76.5%] h-0.5 w-[6%] bg-[#c9bbff]" />
        <div className="absolute right-0 top-[72.8%] w-[43%]"><Check /></div>
      </div>
      <div className="space-y-3 sm:hidden">
        <Record />
        <div className="relative h-[190px] overflow-hidden rounded-xl bg-white"><div className="absolute inset-x-0 -top-[270px]"><BillPage /></div></div>
        <Check />
      </div>
    </div>
  );
}
