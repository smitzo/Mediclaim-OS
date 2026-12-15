import Link from "next/link";
import { ArrowRight, Check, GitFork, Layers3, Play, ReceiptIndianRupee, ShieldCheck, Stethoscope, UserRound } from "lucide-react";
import fixture from "@/public/demo/sample-claim.json";
import { formatDemoDate, formatInr } from "@/lib/demo-format";
import { ClaimMock } from "./claim-mock";
import { IntroVideo } from "./intro-video";

const { identity, discharge_summary: discharge, itemized_bill: bill } = fixture.result.extracted_data;

const stack = ["LangGraph agents", "FastAPI", "Celery + Redis", "PostgreSQL", "PyMuPDF", "OpenAI or Gemini"];

const ticks = ["Page-level classification", "Source-linked evidence", "Decimal-exact totals"];

const steps = [
  {
    number: "01",
    icon: Layers3,
    title: "Classify every page",
    text: "The segregator reads each page with text heuristics first and asks the LLM only about the pages it cannot place.",
    tag: "9 document types",
  },
  {
    number: "02",
    icon: GitFork,
    title: "Route to specialist agents",
    text: "Claim forms go to the ID agent, discharge summaries to the discharge agent, bills and receipts to the bill agent. No agent reads the whole PDF.",
    tag: "3 parallel agents",
  },
  {
    number: "03",
    icon: ShieldCheck,
    title: "Aggregate and validate",
    text: "One claim record with page classifications, extracted fields, source evidence and validation findings. Money stays exact Decimal.",
    tag: `Schema ${fixture.result.schema_version}`,
  },
];

const groups = [
  {
    icon: UserRound,
    title: "Patient & policy",
    page: "Page 1 · Claim form",
    rows: [["Patient", identity.patient_name], ["Policy number", identity.policy_number], ["Insurer", identity.insurance_provider], ["Claim type", identity.claim_type]],
  },
  {
    icon: Stethoscope,
    title: "Discharge summary",
    page: "Page 2 · Discharge summary",
    rows: [["Hospital", discharge.hospital_name], ["Admitted", formatDemoDate(discharge.admission_date)], ["Discharged", formatDemoDate(discharge.discharge_date)], ["Diagnosis", discharge.final_diagnosis]],
  },
  {
    icon: ReceiptIndianRupee,
    title: "Itemised bill",
    page: "Page 3 · Itemised bill",
    rows: [...bill.line_items.map((line) => [line.description, formatInr(line.amount)]), ["Total billed", formatInr(bill.total_amount)]],
  },
];

function Brand({ tone = "dark" }: { tone?: "dark" | "light" }) {
  return (
    <span className="inline-flex items-center gap-3 whitespace-nowrap">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#c9bbff] text-[#0b1027] shadow-[0_0_30px_rgba(201,187,255,0.25)]">
        <svg aria-hidden="true" viewBox="0 0 32 32" className="h-7 w-7" fill="none" stroke="currentColor" strokeLinejoin="round">
          <path d="M10 6.5h8.5L23 11v13.5a1.5 1.5 0 0 1-1.5 1.5h-11.5A1.5 1.5 0 0 1 8.5 24.5v-16.5A1.5 1.5 0 0 1 10 6.5Z" strokeWidth="2" />
          <path d="M18.5 6.5V11H23" strokeWidth="2" />
          <path d="M15.75 14v7M12.25 17.5h7" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      </span>
      <span className="leading-none">
        <span className={`block text-[17px] font-semibold tracking-tight ${tone === "dark" ? "text-white" : "text-slate-950"}`}>Mediclaim OS</span>
        <span className={`mt-1 block text-[10px] font-medium uppercase tracking-[0.22em] ${tone === "dark" ? "text-white/50" : "text-slate-500"}`}>Claim document AI</span>
      </span>
    </span>
  );
}

export function LandingPage() {
  return (
    <div className="landing relative min-h-screen bg-[#f5f6fb] text-slate-950">
      <a href="#main-content" className="sr-only z-50 rounded-md bg-white px-4 py-3 text-sm font-medium text-slate-950 focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to content</a>

      <header className="landing-dark absolute inset-x-0 top-0 z-10 text-white">
        <div className="mx-auto flex max-w-[1360px] items-center justify-between gap-4 px-5 py-5 sm:px-8 lg:px-12 lg:py-6 2xl:max-w-[1440px]">
          <Link href="/" aria-label="Mediclaim OS home" className="rounded-xl"><Brand /></Link>
          <nav aria-label="Main" className="hidden items-center gap-8 whitespace-nowrap text-sm text-white/70 lg:flex">
            <a href="#how-it-works" className="rounded hover:text-white">How it works</a>
            <a href="#extracted" className="rounded hover:text-white">What&apos;s extracted</a>
            <Link href="/workspace" className="rounded hover:text-white">Workspace</Link>
          </nav>
          <Link href="/demo" className="inline-flex h-11 shrink-0 items-center gap-2 rounded-lg bg-[#c9bbff] px-4 text-sm font-semibold text-[#0b1027] transition hover:bg-[#ddd3ff] sm:px-5">
            Run the demo <Play aria-hidden="true" className="h-4 w-4" />
          </Link>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="outline-none">
        <section aria-labelledby="hero-heading" className="landing-dark landing-hero relative flex flex-col overflow-hidden text-white lg:min-h-[max(100svh,820px)]">
          <div aria-hidden="true" className="landing-grid absolute inset-0" />
          <div className="relative mx-auto my-auto grid w-full max-w-[1360px] items-center gap-14 px-5 pb-16 pt-32 sm:px-8 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:gap-12 lg:px-12 lg:pb-16 lg:pt-32 xl:gap-16 2xl:max-w-[1440px]">
            <div className="max-w-[640px] 2xl:max-w-[680px]">
              <p className="landing-rise inline-flex items-center gap-2 rounded-full border border-[#c9bbff]/25 bg-[#c9bbff]/10 px-3 py-1.5 text-xs font-semibold text-[#d9d0ff]">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#c9bbff] shadow-[0_0_10px_#c9bbff]" /> Document AI for medical insurance claims
              </p>
              <h1 id="hero-heading" className="landing-rise mt-7 text-[length:clamp(34px,9.4vw,60px)] font-semibold leading-[1.02] tracking-[-0.045em] lg:text-[length:clamp(44px,calc(4.8vw_-_4px),62px)] 2xl:text-[66px]" style={{ animationDelay: "80ms" }}>
                Stop retyping claims.<br />
                <span className="text-[#c9bbff]">Start reviewing</span><br />
                them.
              </h1>
              <p className="landing-rise mt-7 max-w-[560px] text-base leading-7 text-white/72 sm:text-lg sm:leading-8" style={{ animationDelay: "160ms" }}>
                Mediclaim OS classifies every page of a medical claim, sends each page only to the agent that needs it, and returns one validated record: patient, discharge summary and itemised bill.
              </p>
              <div className="landing-rise mt-9 flex flex-wrap gap-3" style={{ animationDelay: "240ms" }}>
                <Link href="/demo" className="inline-flex h-12 items-center gap-2 rounded-lg bg-[#c9bbff] px-6 text-sm font-semibold text-[#0b1027] shadow-[0_16px_50px_rgba(201,187,255,0.18)] transition hover:bg-[#ddd3ff]">
                  Run the demo <Play aria-hidden="true" className="h-4 w-4" />
                </Link>
                <Link href="/workspace" className="inline-flex h-12 items-center gap-2 rounded-lg border border-white/18 bg-white/[0.03] px-6 text-sm font-medium text-white/85 transition hover:bg-white/10">
                  Open workspace <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </Link>
              </div>
              <ul className="landing-rise mt-8 flex flex-wrap gap-x-6 gap-y-2.5 text-sm text-white/60" style={{ animationDelay: "320ms" }}>
                {ticks.map((tick) => (
                  <li key={tick} className="flex items-center gap-2"><Check aria-hidden="true" className="h-4 w-4 text-[#9be5c9]" /> {tick}</li>
                ))}
              </ul>
            </div>
            <div className="landing-rise mx-auto w-full max-w-[680px] lg:max-w-none" style={{ animationDelay: "200ms" }}>
              <ClaimMock />
            </div>
          </div>
          <div className="relative border-t border-white/[0.08]">
            <div className="mx-auto flex max-w-[1360px] flex-wrap items-center gap-x-8 gap-y-2 px-5 py-5 text-xs text-white/50 sm:px-8 lg:px-12 2xl:max-w-[1440px]">
              <span className="font-semibold uppercase tracking-[0.2em] text-white/60">Built on</span>
              {stack.map((item) => <span key={item}>{item}</span>)}
            </div>
          </div>
        </section>

        <section id="tour" aria-labelledby="tour-heading" className="scroll-mt-6 px-5 pt-20 sm:px-8 lg:px-12 lg:pt-24">
          <div className="mx-auto max-w-[1264px]">
            <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
              <div className="max-w-2xl">
                <p className="text-xs font-bold uppercase tracking-[0.22em] text-[#5b45c4]">Product tour</p>
                <h2 id="tour-heading" className="mt-4 text-3xl font-semibold tracking-[-0.035em] sm:text-4xl">From claim PDF to JSON in 20 seconds.</h2>
                <p id="intro-video-description" className="mt-4 leading-7 text-slate-600">The demo runs the fictional sample claim: each page is classified and routed to its agent, the itemised bill reconciles to ₹48,500 and the claim JSON is ready to export. It plays muted; unmute for the soundtrack.</p>
              </div>
              <Link href="/demo" className="inline-flex shrink-0 items-center gap-2 self-start whitespace-nowrap rounded text-sm font-semibold text-[#4b36b0] hover:underline md:self-auto">
                Try it yourself <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
            </div>
            <div className="mt-10 overflow-hidden rounded-3xl border border-[#0d1330] bg-[#0d1330] p-1.5 shadow-[0_30px_80px_rgba(13,19,48,0.22)] sm:p-2">
              <div className="overflow-hidden rounded-[18px]">
                <IntroVideo />
              </div>
            </div>
          </div>
        </section>

        <section id="how-it-works" aria-labelledby="how-heading" className="scroll-mt-6 px-5 py-20 sm:px-8 lg:px-12 lg:py-24">
          <div className="mx-auto max-w-[1264px]">
            <div className="max-w-2xl">
              <p className="text-xs font-bold uppercase tracking-[0.22em] text-[#5b45c4]">How it works</p>
              <h2 id="how-heading" className="mt-4 text-3xl font-semibold tracking-[-0.035em] sm:text-4xl">One PDF, three specialists, one record.</h2>
              <p className="mt-4 leading-7 text-slate-600">A LangGraph workflow splits the claim by page, extracts in parallel and merges the results, so every field can be traced back to the page it came from.</p>
            </div>
            <ol className="mt-12 grid gap-4 md:grid-cols-3">
              {steps.map(({ number, icon: Icon, title, text, tag }, index) => (
                <li key={number} className={`flex flex-col rounded-3xl border p-7 ${index === 1 ? "border-[#0d1330] bg-[#0d1330] text-white" : "border-slate-200 bg-white"}`}>
                  <div className="flex items-center justify-between">
                    <span className={`grid h-11 w-11 place-items-center rounded-xl ${index === 1 ? "bg-[#c9bbff] text-[#0b1027]" : "bg-[#efebff] text-[#4b36b0]"}`}><Icon aria-hidden="true" className="h-5 w-5" /></span>
                    <span className={`font-mono text-sm ${index === 1 ? "text-white/45" : "text-slate-400"}`}>{number}</span>
                  </div>
                  <h3 className="mt-8 text-xl font-semibold tracking-tight">{title}</h3>
                  <p className={`mt-3 flex-1 text-sm leading-6 ${index === 1 ? "text-white/70" : "text-slate-600"}`}>{text}</p>
                  <p className={`mt-6 inline-flex self-start rounded-full px-3 py-1 text-xs font-semibold ${index === 1 ? "bg-white/10 text-[#d9d0ff]" : "bg-slate-100 text-slate-700"}`}>{tag}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="extracted" aria-labelledby="extracted-heading" className="scroll-mt-6 border-t border-slate-200 bg-white px-5 py-20 sm:px-8 lg:px-12 lg:py-24">
          <div className="mx-auto max-w-[1264px]">
            <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
              <div className="max-w-2xl">
                <p className="text-xs font-bold uppercase tracking-[0.22em] text-[#5b45c4]">What&apos;s extracted</p>
                <h2 id="extracted-heading" className="mt-4 text-3xl font-semibold tracking-[-0.035em] sm:text-4xl">The fields a claims team actually checks.</h2>
                <p className="mt-4 leading-7 text-slate-600">Shown here from the fictional sample claim that ships with the demo. Every value links back to its source page.</p>
              </div>
              <Link href="/demo" className="inline-flex shrink-0 items-center gap-2 self-start whitespace-nowrap rounded text-sm font-semibold text-[#4b36b0] hover:underline md:self-auto">
                Inspect it in the demo <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
            </div>
            <div className="mt-12 grid gap-4 lg:grid-cols-3">
              {groups.map(({ icon: Icon, title, page, rows }) => (
                <article key={title} className="rounded-3xl border border-slate-200 bg-[#f8f9fc] p-6">
                  <div className="flex items-center gap-3">
                    <span className="grid h-10 w-10 place-items-center rounded-xl bg-white text-[#4b36b0] ring-1 ring-slate-200"><Icon aria-hidden="true" className="h-5 w-5" /></span>
                    <div>
                      <h3 className="font-semibold tracking-tight">{title}</h3>
                      <p className="text-xs text-slate-500">{page}</p>
                    </div>
                  </div>
                  <dl className="mt-5 divide-y divide-slate-200/80 rounded-2xl bg-white px-4 ring-1 ring-slate-200">
                    {rows.map(([label, value]) => (
                      <div key={label} className="flex items-baseline justify-between gap-4 py-3 text-sm">
                        <dt className="text-slate-500">{label}</dt>
                        <dd className={`text-right font-medium ${label === "Total billed" ? "text-[#4b36b0]" : "text-slate-900"}`}>{value}</dd>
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
            <div>
              <p className="text-sm font-semibold text-[#c9bbff]">No account, no backend, no real patient data</p>
              <h2 id="cta-heading" className="mt-3 max-w-2xl text-2xl font-semibold tracking-tight sm:text-3xl">Run the sample claim end to end and export its JSON in your browser.</h2>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link href="/demo" className="inline-flex h-12 items-center gap-2 rounded-lg bg-white px-6 text-sm font-semibold text-[#0b1027] transition hover:bg-white/90">
                Run the demo <Play aria-hidden="true" className="h-4 w-4" />
              </Link>
              <Link href="/workspace" className="inline-flex h-12 items-center gap-2 rounded-lg border border-white/20 px-6 text-sm font-medium text-white/85 transition hover:bg-white/10">
                Company workspace
              </Link>
            </div>
          </div>
        </section>

      </main>

      <footer className="border-t border-slate-200 bg-[#f5f6fb] px-5 py-8 sm:px-8 lg:px-12">
        <div className="mx-auto flex max-w-[1264px] flex-col justify-between gap-5 text-sm text-slate-600 md:flex-row md:items-center">
          <Brand tone="light" />
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2">
            <Link href="/demo" className="rounded hover:text-slate-950">Demo</Link>
            <Link href="/workspace" className="rounded hover:text-slate-950">Workspace</Link>
            <a href="#how-it-works" className="rounded hover:text-slate-950">How it works</a>
          </nav>
          <p className="text-xs text-slate-500">Demo data is fictional. Not for clinical or claim approval decisions.</p>
        </div>
      </footer>
    </div>
  );
}
