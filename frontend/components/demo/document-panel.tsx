import { FileText } from "lucide-react";
import type { ReactNode } from "react";
import { card } from "@/components/ui";
import { demoSample } from "@/lib/demo-sample";

export function DocumentPanel({ children }: { children: ReactNode }) {
  return (
    <section aria-labelledby="demo-document-heading" className={`${card} min-w-0 p-4 sm:p-5`}>
      <h2 id="demo-document-heading" tabIndex={-1} className="mb-4 flex items-center gap-2 rounded-sm font-semibold"><FileText aria-hidden="true" className="h-4 w-4 text-brand-600" /> <span className="min-w-0 break-words">{demoSample.filename}</span></h2>
      {children}
    </section>
  );
}
