import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, Building2, EyeOff, FileSearch, Gauge, History, Layers, ListChecks, Mail, PencilLine, Plus, ReceiptIndianRupee, Table2, TriangleAlert, UserCheck, UsersRound } from "lucide-react";
import { Brand } from "@/components/brand";
import { CONTACT_EMAIL } from "@/lib/contact";
import { ClaimCheck } from "./claim-check";
import { ClaimPreview } from "./claim-preview";
import { DashboardPreview } from "./dashboard-preview";
import { IntroVideo } from "./intro-video";

const links = [["#product", "Product"], ["#how-it-works", "How it works"], ["#security", "Security"], ["#questions", "Questions"]];

const facts = [
  ["Every value", "links to its page in the PDF, or is marked as not found"],
  ["Every bill", "is added up again and compared with its printed total"],
  ["Every decision", "is saved with the reviewer’s name, note and time"],
];

const features = [
  { icon: Layers, title: "Pages in any order", text: "Claim forms, discharge summaries, bills, prescriptions, lab reports and receipts can arrive in one PDF. Each page is identified before it is read." },
  { icon: ReceiptIndianRupee, title: "Bills kept apart", text: "The hospital bill, pharmacy invoice and receipts are totalled separately. Lab results never end up in the charges." },
  { icon: FileSearch, title: "Values you can trace", text: "Select a field to open the page it came from. A value that is not in the PDF is flagged." },
  { icon: TriangleAlert, title: "Problems found for you", text: "Missing values, totals that do not add up, repeated charges, wrong dates and mismatched patients are listed on the claim." },
  { icon: PencilLine, title: "Corrections beside the PDF", text: "Fix a value, add a missed charge, then approve or reject. The original extraction is kept next to the correction." },
  { icon: ListChecks, title: "Many claims at once", text: "Combine status filters, select claims across pages, then export, retry or delete them together." },
];

const steps = [
  ["Upload", "Add one claim PDF or several at a time."],
  ["Extract", "Pages are sorted, then patient, stay and bill details are read."],
  ["Check", "Rules look for missing, conflicting and repeated values."],
  ["Decide", "Your team reviews what was flagged and exports the result."],
];

const controls = [
  { icon: Building2, title: "Separate workspaces", text: "Every request is limited to the signed-in company. One company cannot list, open or export another’s claims." },
  { icon: UsersRound, title: "Roles for each job", text: "Uploaders add claims, reviewers decide on them, and administrators can also delete claims and add people." },
  { icon: EyeOff, title: "Suspicious PDFs held", text: "Hidden text, or wording that tries to instruct the AI, sends the claim to a person instead of being trusted." },
  { icon: History, title: "Review history", text: "Each saved review is a new version. If two people edit the same claim, the second is told before anything is overwritten." },
  { icon: Gauge, title: "Limits on use", text: "Sign-in attempts, upload sizes and daily processing all have limits." },
  { icon: Table2, title: "Your data, exportable", text: "Download one claim or a selection as CSV for a spreadsheet, or JSON for another system." },
];

const questions = [
  ["Does AI approve or reject claims?", "No. AI reads the pages. Fixed rules check the values, and only a person can approve or reject a claim."],
  ["What happens when a scan is hard to read?", "The pages that could be read are kept, and the claim is marked Incomplete so someone can check it or retry it."],
  ["Which documents does it understand?", "Claim forms, identity documents, discharge summaries, itemised bills, pharmacy invoices, receipts, prescriptions, lab reports and bank details. Other pages are kept and marked as unrecognised."],
  ["Does it handle Indian bills?", "Yes. It reads rupee amounts with lakh commas and day-first dates. Other currencies keep the code printed on the bill."],
  ["Where does the claim data go?", "PDFs and results are stored in the workspace’s own database. Page text and images are sent to the AI provider configured for the deployment, and nowhere else."],
  ["Can I try it without uploading anything?", "Yes. The demo workspace opens in your browser with fictional claims. Your changes stay in that tab and disappear when you reload."],
];

const focus = "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-300";
const primary = `inline-flex min-h-12 items-center gap-2 rounded-xl bg-brand-300 px-6 text-sm font-semibold text-ink-950 transition-colors hover:bg-brand-200 ${focus}`;
const secondary = `inline-flex min-h-12 items-center gap-2 rounded-xl border border-white/20 px-6 text-sm font-semibold text-white transition-colors hover:bg-white/[0.07] ${focus}`;
const tile = "rounded-2xl border border-white/10 bg-white/[0.035] p-6 sm:p-7";
const link = `rounded text-white/75 hover:text-white ${focus}`;

/** One section of the page. Neighbours differ only by a slight change of tone. */
function Band({ id, raised = false, title, text, children }: { id: string; raised?: boolean; title: string; text?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className={`scroll-mt-16 border-t border-white/[0.07] px-5 py-20 sm:px-8 lg:py-28 ${raised ? "bg-ink-900" : ""}`}>
      <div className="mx-auto max-w-[1180px]">
        <div className="mx-auto max-w-3xl text-center">
          <h2 id={`${id}-heading`} className="text-balance text-3xl font-semibold tracking-[-0.035em] sm:text-[44px] sm:leading-[1.1]">{title}</h2>
          {text ? <p className="mx-auto mt-5 max-w-2xl text-pretty text-lg leading-8 text-white/70">{text}</p> : null}
        </div>
        {children}
      </div>
    </section>
  );
}

function Tiles({ items }: { items: typeof features }) {
  return (
    <ul className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map(({ icon: Icon, title, text }) => (
        <li key={title} className={tile}>
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-300/15 text-brand-300"><Icon aria-hidden="true" className="h-5 w-5" /></span>
          <h3 className="mt-5 font-semibold tracking-tight">{title}</h3>
          <p className="mt-2 text-sm leading-6 text-white/70">{text}</p>
        </li>
      ))}
    </ul>
  );
}

/** A light product screen set into the dark page. */
function Screen({ children }: { children: ReactNode }) {
  return <div className="landing-screen mt-14 rounded-[26px] border border-white/10 bg-ink-850 p-2 shadow-[0_40px_120px_rgba(0,0,0,0.45)] sm:p-3"><div className="rounded-[18px] bg-[#f3f3f9] text-slate-950">{children}</div></div>;
}

export function LandingPage() {
  return (
    <div className="landing min-h-screen bg-ink-950 text-white">
      <a href="#main-content" className="sr-only z-50 rounded-md bg-white px-4 py-3 text-sm font-medium text-slate-950 focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to content</a>
      <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-ink-950/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1328px] items-center justify-between gap-4 px-5 py-3 sm:px-8">
          <Link href="/" aria-label="Mediclaim OS home" className={`rounded-xl ${focus}`}><Brand /></Link>
          <nav aria-label="Main" className="hidden items-center gap-8 text-sm lg:flex">{links.map(([href, label]) => <a key={href} href={href} className={link}>{label}</a>)}</nav>
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Link href="/workspace" className={`inline-flex min-h-10 items-center whitespace-nowrap rounded-lg px-3 text-white/85 hover:text-white ${focus}`}>Sign in</Link>
            <Link href="/demo" className={`hidden min-h-10 items-center whitespace-nowrap rounded-lg bg-brand-300 px-4 text-ink-950 hover:bg-brand-200 sm:inline-flex ${focus}`}>Open the demo</Link>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="outline-none">
        <section aria-labelledby="hero-heading" className="night relative overflow-hidden">
          <div aria-hidden="true" className="landing-grid absolute inset-0" />
          <div className="relative mx-auto grid max-w-[1328px] items-center gap-14 px-5 pb-20 pt-14 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:pb-24 lg:pt-20">
            <div>
              <h1 id="hero-heading" className="landing-rise text-[length:clamp(34px,9.4vw,60px)] font-semibold leading-[1.04] tracking-[-0.045em] lg:text-[length:clamp(44px,4.3vw,60px)]">Stop retyping claims.<br /><span className="text-brand-300">Start reviewing them.</span></h1>
              <p className="landing-rise mt-6 max-w-[540px] text-pretty text-lg leading-8 text-white/75" style={{ animationDelay: "80ms" }}>Upload a medical claim PDF. Mediclaim OS pulls out the patient, policy, hospital stay and bill, shows the page each value was found on, and lists what needs a second look.</p>
              <div className="landing-rise mt-9 flex flex-wrap gap-3" style={{ animationDelay: "160ms" }}>
                <Link href="/demo" className={primary}>Open the demo <ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
                <Link href="/workspace#register" className={secondary}>Create a workspace</Link>
              </div>
              <p className="landing-rise mt-5 text-sm text-white/70" style={{ animationDelay: "160ms" }}>The demo uses fictional claims and needs no account.</p>
            </div>
            <div className="landing-rise mx-auto w-full max-w-[640px] lg:max-w-none" style={{ animationDelay: "120ms" }}><ClaimPreview /></div>
          </div>
        </section>

        <section aria-label="What every claim gets" className="border-t border-white/[0.07]">
          <dl className="mx-auto grid max-w-[1328px] divide-white/[0.07] px-5 max-sm:divide-y sm:grid-cols-3 sm:divide-x sm:px-8">
            {facts.map(([title, text]) => <div key={title} className="py-6 sm:px-8 sm:py-9 sm:first:pl-0"><dt className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</dt><dd className="mt-1.5 text-sm leading-6 text-white/70">{text}</dd></div>)}
          </dl>
        </section>

        <Band id="video" title="Find the missing ₹1,500" text="The bill says ₹37,320, but the charges read from it add up to ₹35,820. Watch a reviewer track down the difference in 25 seconds.">
          <Screen><IntroVideo /></Screen>
        </Band>

        <Band id="product" raised title="From a mixed PDF to a claim you can decide on" text="Claims arrive as one long file with the forms, bills and reports mixed together. Mediclaim OS does the sorting and typing, and leaves the judgement to your team."><Tiles items={features} /></Band>

        <Band id="how-it-works" title="Four steps, and one of them is yours">
          <ol className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map(([title, text], index) => <li key={title} className={tile}><h3 className="font-semibold tracking-tight"><span className="mr-2 tabular-nums text-brand-300">{index + 1}</span>{title}</h3><p className="mt-2 text-sm leading-6 text-white/70">{text}</p></li>)}
          </ol>
          <Screen><ClaimCheck /></Screen>
        </Band>

        <Band id="dashboard" raised title="See what is waiting, and why" text="The overview shows new claims, the problems found and the ones that have waited longest. Select anything here to open it in the demo workspace.">
          <Screen><div className="p-4 sm:p-7"><DashboardPreview /></div></Screen>
        </Band>

        <Band id="security" title="Built for medical documents" text="Claims hold health and bank details, so access is narrow and uncertain results go to a person."><Tiles items={controls} /></Band>

        <Band id="questions" raised title="Questions teams ask first">
          <div className="mt-14 grid items-start gap-4 md:grid-cols-2">
            {questions.map(([question, answer]) => (
              <details key={question} className="group rounded-2xl border border-white/10 bg-white/[0.035]">
                <summary className={`flex cursor-pointer list-none items-center justify-between gap-4 rounded-2xl p-6 font-medium [&::-webkit-details-marker]:hidden ${focus}`}>{question}<Plus aria-hidden="true" className="h-4 w-4 shrink-0 text-white/60 transition-transform group-open:rotate-45" /></summary>
                <p className="-mt-2 px-6 pb-6 text-sm leading-6 text-white/70">{answer}</p>
              </details>
            ))}
          </div>
          <p className="mt-10 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-white/75"><Mail aria-hidden="true" className="h-4 w-4 text-brand-300" /> Something else? Write to <a href={`mailto:${CONTACT_EMAIL}`} className={`rounded font-semibold text-brand-300 hover:underline ${focus}`}>{CONTACT_EMAIL}</a></p>
        </Band>

        <section aria-labelledby="start-heading" className="night-low border-t border-white/[0.07] px-5 py-24 text-center sm:px-8 lg:py-32">
          <UserCheck aria-hidden="true" className="mx-auto h-8 w-8 text-brand-300" />
          <h2 id="start-heading" className="mx-auto mt-6 max-w-2xl text-balance text-3xl font-semibold tracking-[-0.035em] sm:text-[44px] sm:leading-[1.1]">Review your first claim now</h2>
          <p className="mx-auto mt-5 max-w-xl text-lg leading-8 text-white/70">Start with a flagged claim in the demo, or create a workspace and upload your own PDF.</p>
          <div className="mt-9 flex flex-wrap justify-center gap-3"><Link href="/demo" className={primary}>Open the demo <ArrowRight aria-hidden="true" className="h-4 w-4" /></Link><Link href="/workspace#register" className={secondary}>Create a workspace</Link></div>
        </section>
      </main>

      <footer className="border-t border-white/[0.07] px-5 py-10 sm:px-8">
        <div className="mx-auto flex max-w-[1180px] flex-col gap-6 text-sm md:flex-row md:items-center md:justify-between">
          <Brand />
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2">{links.map(([href, label]) => <a key={href} href={href} className={link}>{label}</a>)}<Link href="/demo" className={link}>Demo</Link></nav>
        </div>
        <p className="mx-auto mt-8 max-w-[1180px] border-t border-white/[0.07] pt-6 text-sm text-white/65">All names, hospitals and claims shown here are fictional. Extracted values need human review before any claim decision.</p>
      </footer>
    </div>
  );
}
