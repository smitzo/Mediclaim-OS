import Image from "next/image";
import { BadgeCheck, CheckCircle2, FileJson2, ScanText } from "lucide-react";
import fixture from "@/public/demo/sample-claim.json";
import { formatDemoDate, formatInr } from "@/lib/demo-format";

const { identity, discharge_summary: discharge, itemized_bill: bill } = fixture.result.extracted_data;

const pageMeta: Record<string, { label: string; agent: string; chip: string }> = {
  claim_forms: { label: "Claim form", agent: "ID agent", chip: "bg-violet-100 text-violet-800" },
  discharge_summary: { label: "Discharge", agent: "Discharge agent", chip: "bg-sky-100 text-sky-800" },
  itemized_bill: { label: "Itemised bill", agent: "Bill agent", chip: "bg-amber-100 text-amber-900" },
};

const fields: Array<[string, string]> = [
  ["Patient", identity.patient_name],
  ["Policy", identity.policy_number],
  ["Hospital", discharge.hospital_name],
  ["Diagnosis", discharge.final_diagnosis],
  ["Stay", `${formatDemoDate(discharge.admission_date).replace(/ \d{4}$/, "")} – ${formatDemoDate(discharge.discharge_date)}`],
];

// Line items ordered by amount so the bar reads as a breakdown of the total.
const lines = [...bill.line_items].sort((a, b) => Number(b.amount) - Number(a.amount));
const barTones = ["bg-[#c9bbff]", "bg-[#8f7cf0]", "bg-[#5fd0b0]", "bg-[#f3c46b]"];
// Scalar fields across identity, discharge and bill; line items are counted separately.
const fieldCount = Object.values(fixture.result.extracted_data)
  .flatMap((group) => Object.values(group))
  .filter((value) => !Array.isArray(value)).length;
const totalPaise = lines.reduce((sum, line) => sum + Number(line.amount.replace(".", "")), 0);

/** A static product mock of the real pipeline, built from the bundled synthetic sample. */
export function ClaimMock() {
  return (
    <div className="relative" aria-label="Product preview: a sample claim PDF classified into pages and extracted into validated fields" role="img">
      <div className="rounded-[26px] border border-white/10 bg-white/[0.04] p-2.5 shadow-[0_40px_120px_-20px_rgba(70,40,160,0.55)] backdrop-blur-sm sm:p-3">
        <div className="overflow-hidden rounded-[20px] bg-[#f6f7fb] p-4 text-slate-900 sm:p-5">
          <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3.5">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#5b45c4]">Claim {fixture.result.claim_id}</p>
              <p className="mt-1 truncate text-base font-semibold tracking-tight sm:text-lg">{fixture.filename}</p>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-[0_6px_18px_rgba(5,150,105,0.3)]">
              <BadgeCheck aria-hidden="true" className="h-3.5 w-3.5" /> Validated
            </span>
          </div>

          <div className="mt-3.5 grid grid-cols-3 gap-2.5">
            {[
              ["Pages classified", `${fixture.pages.length} / ${fixture.pages.length}`, "routed to 3 agents"],
              ["Fields extracted", String(fieldCount), `+ ${bill.line_items.length} line items`],
              ["Total billed", formatInr(bill.total_amount), "reconciled"],
            ].map(([label, value, note]) => (
              <div key={label} className="rounded-xl border border-slate-200 bg-white p-2.5 sm:p-3">
                <p className="text-[9px] font-medium uppercase leading-tight tracking-wide text-slate-500 sm:text-[10px]">{label}</p>
                <p className="mt-1.5 text-base font-semibold tracking-tight sm:text-xl">{value}</p>
                <p className="mt-0.5 text-[9px] leading-tight text-emerald-700 sm:text-[10px]">{note}</p>
              </div>
            ))}
          </div>

          <div className="mt-3.5 rounded-xl border border-slate-200 bg-white p-3">
            <div className="flex items-center justify-between">
              <p className="flex items-center gap-1.5 text-xs font-semibold"><ScanText aria-hidden="true" className="h-3.5 w-3.5 text-[#5b45c4]" /> Segregator</p>
              <p className="hidden text-[10px] text-slate-500 sm:block">each page to one specialist agent</p>
            </div>
            <ol className="mt-2.5 grid grid-cols-3 gap-2.5">
              {fixture.pages.map((page) => {
                const meta = pageMeta[page.documentType];
                return (
                  <li key={page.number} className="flex min-w-0 flex-col items-start gap-2 rounded-lg bg-slate-50 p-1.5 ring-1 ring-slate-200/70 sm:flex-row sm:items-center sm:gap-2.5">
                    <div className="relative h-[68px] w-[58px] shrink-0 overflow-hidden rounded-[5px] bg-white shadow-sm ring-1 ring-slate-200">
                      {/* Crop to the page header so the hospital mark and document title read at small sizes. */}
                      <Image src={page.preview} alt="" width={952} height={1348} sizes="96px" className="absolute left-[-6px] top-[-4px] w-[210%] max-w-none" priority />
                      <span aria-hidden="true" className="landing-scan absolute inset-x-0 top-0 h-6 bg-gradient-to-b from-transparent via-violet-400/40 to-transparent" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[9px] font-medium text-slate-500">Page {page.number}</p>
                      <p className={`mt-1 inline-block max-w-full truncate rounded px-1.5 py-0.5 text-[9px] font-semibold sm:text-[10px] ${meta.chip}`}>{meta.label}</p>
                      <p className="mt-1 truncate text-[9px] text-slate-500">→ {meta.agent}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>

          <div className="mt-3.5 grid gap-2.5 sm:grid-cols-[1.08fr_1fr]">
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <p className="text-xs font-semibold">Extracted fields</p>
              <dl className="mt-1.5 divide-y divide-slate-100">
                {fields.map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between gap-3 py-[5px] text-[11px]">
                    <dt className="text-slate-500">{label}</dt>
                    <dd className="truncate text-right font-medium text-slate-900">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="flex flex-col rounded-xl bg-[#0d1330] p-3.5 text-white">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-medium uppercase tracking-wide text-white/55">Itemised bill</p>
                <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[9px] text-white/70">{bill.currency}</span>
              </div>
              <p className="mt-2 text-[30px] font-semibold leading-none tracking-tight text-[#c9bbff]">{formatInr(bill.total_amount)}</p>
              <p className="mt-1 text-[10px] text-white/55">{bill.line_items.length} line items · tax {formatInr(bill.tax)}</p>
              <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-white/10">
                {lines.map((line, index) => (
                  <span key={line.description} className={barTones[index]} style={{ width: `${(Number(line.amount.replace(".", "")) / totalPaise) * 100}%` }} />
                ))}
              </div>
              <ul className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1 text-[9.5px] text-white/70">
                {lines.map((line, index) => (
                  <li key={line.description} className="flex items-center gap-1.5 truncate">
                    <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${barTones[index]}`} />
                    <span className="truncate">{line.description.replace(" charges", "")}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="mt-3.5 flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2.5">
            <p className="flex items-center gap-2 text-[11px] font-semibold text-emerald-900">
              <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-emerald-600" />
              Line items reconcile to the billed total
            </p>
            <span className="hidden shrink-0 text-[10px] text-emerald-800 sm:inline">0 validation findings</span>
          </div>
        </div>
      </div>

      <div className="absolute -bottom-6 -left-6 hidden items-center gap-3 rounded-2xl border border-white/10 bg-[#141a3a]/95 p-3 pr-4 text-white shadow-2xl lg:flex">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#c9bbff]/15 text-[#c9bbff]"><FileJson2 aria-hidden="true" className="h-5 w-5" /></span>
        <div>
          <p className="text-xs font-semibold">Claim JSON ready</p>
          <p className="text-[10px] text-white/55">schema {fixture.result.schema_version} · {fixture.pages.length} pages · synthetic sample</p>
        </div>
      </div>
    </div>
  );
}
