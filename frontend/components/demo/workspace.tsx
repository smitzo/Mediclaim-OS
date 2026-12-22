"use client";

import { useDemo } from "@/lib/use-demo";
import { DemoFrame } from "./frame";
import { DocumentPanel } from "./document-panel";
import { DocumentViewer } from "./document-viewer";
import { useState } from "react";
import { ResultsPanel } from "./results-panel";
import { ResultInspector } from "./result-inspector";

export function DemoWorkspace() {
  const demo = useDemo();
  const [page, setPage] = useState(1);
  function reset() { demo.reset(); setPage(1); }
  function viewSource(number: number) {
    setPage(number);
    const heading = document.getElementById("demo-document-heading");
    heading?.focus({ preventScroll: true });
    if (window.matchMedia("(max-width: 1023px)").matches) heading?.scrollIntoView({ block: "start", behavior: "auto" });
  }
  return (
    <DemoFrame onReset={reset}>
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {demo.status === "complete" ? "Sample claim loaded. Its extracted values are ready to compare with the PDF." : demo.status === "loading" ? "Loading the sample claim." : demo.status === "error" ? "The sample claim could not be loaded." : ""}
      </p>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
        <DocumentPanel><DocumentViewer key={demo.revision} page={page} onPageChange={setPage} /></DocumentPanel>
        <ResultsPanel result={demo.result} status={demo.status} error={demo.error} onRun={demo.run}>
          {demo.result ? <ResultInspector result={demo.result} onSource={viewSource} /> : null}
        </ResultsPanel>
      </div>
    </DemoFrame>
  );
}
