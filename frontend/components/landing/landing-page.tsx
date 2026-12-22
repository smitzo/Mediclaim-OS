import Link from "next/link";
import { ArrowRight, ReceiptIndianRupee, Stethoscope, UserRound } from "lucide-react";
import fixture from "@/public/demo/sample-claim.json";
import { Brand } from "@/components/brand";
import { formatDemoDate, formatInr } from "@/lib/demo-format";
import { ClaimPreview } from "./claim-preview";
import { IntroVideo } from "./intro-video";

const { identity, discharge_summary: discharge, itemized_bill: bill } = fixture.result.extracted_data;

const steps = [
  { title: "Upload the claim", text: "The claim form, discharge summary, bills and receipts can be in one PDF. Upload one claim or several at a time." },
  { title: "Each page is identified and read", text: "Lab results are kept out of the charges, and receipts are listed separately from the hospital bill." },
  { title: "You check and decide", text: "Open the PDF beside the extracted values, correct what is wrong, then approve or reject the claim with a note." },
];

const checks = [
  ["A required value is missing", "Such as the policy number or discharge date."],
  ["Documents disagree", "The patient or policy differs from one document to another."],
  ["Charges do not add up", "The line items, tax and discount do not match the billed total."],
  ["A charge appears twice", "The same item, date and amount is repeated."],
  ["Dates are wrong or unclear", "Admission is after discharge, or a date cannot be read with certainty."],
  ["A value cannot be traced", "The extracted value was not found in the text of the PDF."],
];

const groups = [
  { icon: UserRound, title: "Patient and policy", page: "Page 1", rows: [["Patient", identity.patient_name], ["Policy number", identity.policy_number], ["Insurer", identity.insurance_provider]] },
  { icon: Stethoscope, title: "Hospital stay", page: "Page 2", rows: [["Hospital", discharge.hospital_name], ["Admitted", formatDemoDate(discharge.admission_date)], ["Discharged", formatDemoDate(discharge.discharge_date)], ["Diagnosis", discharge.final_diagnosis]] },
  { icon: ReceiptIndianRupee, title: "Bill", page: "Page 3", rows: [...bill.line_items.map((line) => [line.description, formatInr(line.amount)]), ["Total billed", formatInr(bill.total_amount)]] },
];

const primary = "inline-flex min-h-12 items-center gap-2 rounded-lg bg-[#c9bbff] px-6 text-sm font-semibold text-[#0b1027] transition-colors hover:bg-[#ddd3ff]";
const secondary = "inline-flex min-h-12 items-center gap-2 rounded-lg border border-white/25 px-6 text-sm font-semibold text-white transition-colors hover:bg-white/10";
const heading = "text-3xl font-semibold tracking-[-0.035em] sm:text-4xl";

export function LandingPage() {
  return (
    <div className="landing relative min-h-screen bg-[#f5f6fb] text-slate-950">
      <a href="#main-content" className="sr-only z-50 rounded-md bg-white px-4 py-3 text-sm font-medium text-slate-950 focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to content</a>

      <header className="landing-dark absolute inset-x-0 top-0 z-10 text-white">
        <div className="mx-auto flex max-w-[1360px] items-center justify-between gap-4 px-5 py-5 sm:px-8 lg:px-12 lg:py-6">
          <Link href="/" aria-label="Mediclaim OS home" className="rounded-xl"><Brand /></Link>
          <nav aria-label="Main" className="flex items-center gap-7 whitespace-nowrap text-sm text-white/80">
            <a href="#how-it-works" className="hidden rounded hover:text-white md:inline">How it works</a>
            <a href="#checks" className="hidden rounded hover:text-white md:inline">What it checks</a>
            <Link href="/workspace" className="inline-flex min-h-11 items-center rounded-lg border border-white/25 px-4 font-semibold text-white hover:bg-white/10">Sign in</Link>
          </nav>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="outline-none">
        <section aria-labelledby="hero-heading" className="landing-dark landing-hero overflow-hidden text-white">
          <div className="mx-auto grid w-full max-w-[1360px] items-center gap-14 px-5 pb-16 pt-32 sm:px-8 lg:min-h-[min(100svh,860px)] lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:gap-14 lg:px-12 lg:pb-20 lg:pt-32">
            <div className="max-w-[640px]">
              <h1 id="hero-heading" className="landing-rise text-[length:clamp(33px,9vw,60px)] font-semibold leading-[1.05] tracking-[-0.045em] lg:text-[length:clamp(42px,4.35vw,60px)]">
                Stop retyping claims.<br />
                <span className="text-[#c9bbff]">Start reviewing them.</span>
              </h1>
              <p className="landing-rise mt-7 max-w-[540px] text-base leading-7 text-white/80 sm:text-lg sm:leading-8" style={{ animationDelay: "80ms" }}>
                Upload a medical claim PDF. Mediclaim OS pulls out the patient, policy, hospital stay and bill, shows the page each value was found on, and lists what needs a second look.
              </p>
              <div className="landing-rise mt-9 flex flex-wrap gap-3" style={{ animationDelay: "160ms" }}>
                <Link href="/demo" className={primary}>Try a sample claim <ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
                <Link href="/workspace" className={secondary}>Open workspace</Link>
              </div>
              <p className="landing-rise mt-5 text-sm text-white/70" style={{ animationDelay: "160ms" }}>The sample is fictional and needs no account.</p>
            </div>
            <div className="landing-rise mx-auto w-full max-w-[680px] lg:max-w-none" style={{ animationDelay: "120ms" }}><ClaimPreview /></div>
          </div>
        </section>

        <section id="how-it-works" aria-labelledby="how-heading" className="scroll-mt-6 px-5 py-20 sm:px-8 lg:px-12 lg:py-24">
          <div className="mx-auto max-w-[1264px]">
            <h2 id="how-heading" className={heading}>From PDF to decision</h2>
            <ol className="mt-10 grid gap-x-10 gap-y-8 md:grid-cols-3">
              {steps.map(({ title, text }, index) => (
                <li key={title} className="border-t-2 border-[#5b45c4] pt-5">
                  <h3 className="text-lg font-semibold tracking-tight"><span className="mr-2 text-[#5b45c4]">{index + 1}.</span>{title}</h3>
                  <p className="mt-2 leading-7 text-slate-700">{text}</p>
                </li>
              ))}
            </ol>
            <div id="tour" className="mt-16 grid scroll-mt-6 items-center gap-8 lg:grid-cols-[minmax(0,0.6fr)_minmax(0,1.4fr)] lg:gap-12">
              <div>
                <h2 id="tour-heading" className="text-2xl font-semibold tracking-[-0.03em] sm:text-3xl">Watch the sample claim</h2>
                <p id="intro-video-description" className="mt-3 leading-7 text-slate-700">A 20-second tour of the fictional three-page claim, from PDF to finished record. It plays without sound until you unmute it.</p>
              </div>
              <div role="region" aria-labelledby="tour-heading" className="overflow-hidden rounded-2xl bg-[#0d1330] p-1.5 shadow-[0_30px_80px_rgba(13,19,48,0.22)]"><div className="overflow-hidden rounded-[11px]"><IntroVideo /></div></div>
            </div>
          </div>
        </section>

        <section id="checks" aria-labelledby="checks-heading" className="landing-dark scroll-mt-6 bg-[#0d1330] px-5 py-20 text-white sm:px-8 lg:px-12 lg:py-24">
          <div className="mx-auto grid max-w-[1264px] gap-10 lg:grid-cols-[minmax(0,0.6fr)_minmax(0,1.4fr)] lg:gap-12">
            <div>
              <h2 id="checks-heading" className={heading}>What gets flagged</h2>
              <p className="mt-4 leading-7 text-white/80">A claim with any of these is marked “Needs review” until someone on your team has dealt with it.</p>
            </div>
            <ul className="grid gap-x-10 sm:grid-cols-2">
              {checks.map(([title, text]) => <li key={title} className="border-t border-white/20 py-5"><h3 className="font-semibold">{title}</h3><p className="mt-1.5 text-sm leading-6 text-white/75">{text}</p></li>)}
            </ul>
          </div>
        </section>

        <section id="extracted" aria-labelledby="extracted-heading" className="scroll-mt-6 bg-white px-5 py-20 sm:px-8 lg:px-12 lg:py-24">
          <div className="mx-auto max-w-[1264px]">
            <h2 id="extracted-heading" className={heading}>What you get from each claim</h2>
            <p className="mt-4 max-w-2xl leading-7 text-slate-700">These are the main values from the sample claim. Export one claim or a selection as CSV for a spreadsheet, or JSON for another system.</p>
            <div className="mt-10 grid gap-5 lg:grid-cols-3">
              {groups.map(({ icon: Icon, title, page, rows }) => (
                <article key={title} aria-label={title} className="rounded-2xl border border-slate-200 bg-[#f8f9fc] p-6">
                  <div className="flex items-center gap-2.5"><Icon aria-hidden="true" className="h-5 w-5 text-[#5b45c4]" /><h3 className="mr-auto font-semibold tracking-tight">{title}</h3><p className="text-sm text-slate-600">{page}</p></div>
                  <dl className="mt-4 divide-y divide-slate-200">
                    {rows.map(([label, value]) => (
                      <div key={label} className="flex items-baseline justify-between gap-4 py-3 text-sm">
                        <dt className="text-slate-600">{label}</dt>
                        <dd className={`text-right ${label === "Total billed" ? "font-semibold text-[#4b36b0]" : "font-medium"}`}>{value}</dd>
                      </div>
                    ))}
                  </dl>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section aria-labelledby="cta-heading" className="landing-dark landing-hero px-5 py-16 text-white sm:px-8 lg:px-12">
          <div className="mx-auto flex max-w-[1264px] flex-col items-start justify-between gap-8 md:flex-row md:items-center">
            <h2 id="cta-heading" className="max-w-xl text-2xl font-semibold tracking-tight sm:text-3xl">Check a sample claim against its PDF.</h2>
            <div className="flex flex-wrap gap-3">
              <Link href="/demo" className={primary}>Try a sample claim <ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
              <Link href="/workspace" className={secondary}>Open workspace</Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="px-5 py-8 sm:px-8 lg:px-12">
        <div className="mx-auto flex max-w-[1264px] flex-col justify-between gap-5 text-sm text-slate-700 md:flex-row md:items-center">
          <Brand tone="light" />
          <p>Sample data is fictional. Extracted values need human review before any claim decision.</p>
        </div>
      </footer>
    </div>
  );
}
