import { AlertCircle, ArrowRight, Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import { card, primaryButton } from "@/components/ui";
import type { DemoResult } from "@/lib/demo-sample";
import type { DemoStatus } from "@/lib/use-demo";

export function ResultsPanel({ result, status, error, onRun, children }: {
  result: DemoResult | null; status: DemoStatus; error: string | null; onRun: () => void; children?: ReactNode;
}) {
  const loading = status === "loading";
  return (
    <section aria-labelledby="demo-results-heading" aria-busy={loading} className={`${card} min-w-0 p-4 sm:p-5`}>
      <h2 id="demo-results-heading" className="font-semibold">Extracted values</h2>
      {result ? children : (
        <div className="mt-4 grid min-h-[300px] place-items-center rounded-xl bg-[#f6f3ff] px-5 py-10 text-center lg:min-h-[560px]">
          <div className="max-w-xs">
            {status === "error"
              ? <p role="alert" className="mb-5 flex items-start gap-2 text-left text-sm leading-6 text-rose-900"><AlertCircle aria-hidden="true" className="mt-1 h-4 w-4 shrink-0" />{error}</p>
              : <p className="mb-5 text-sm leading-6 text-slate-700">Patient, hospital stay and bill details taken from the three pages of this PDF.</p>}
            <button type="button" onClick={onRun} disabled={loading} className={primaryButton}>
              {loading ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : null}
              {loading ? "Loading…" : status === "error" ? "Try again" : "Show extracted values"}
              {loading || status === "error" ? null : <ArrowRight aria-hidden="true" className="h-4 w-4" />}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
