"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import { AlertCircle, CheckCircle2, FileText, Loader2, UploadCloud, X } from "lucide-react";
import { card, primaryButton } from "@/components/ui";
import { ClaimJob, UploadLimits, getUploadLimits, submitClaim } from "@/lib/api";
import { formatBytes, plural } from "@/lib/claim-format";
import { runAll } from "@/lib/pool";

type Upload = { key: string; file: File; state: "ready" | "sending" | "done" | "refused"; reason?: string };

function newKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function refusal(file: File, limits: UploadLimits | null): string | undefined {
  if (!file.name.toLowerCase().endsWith(".pdf")) return "Not a PDF file.";
  if (!file.size) return "The file is empty.";
  if (limits && file.size > limits.max_upload_bytes) return `Larger than the ${formatBytes(limits.max_upload_bytes)} limit.`;
}

export function UploadPanel({ onUploaded, onViewClaims }: { onUploaded: (jobs: ClaimJob[]) => void; onViewClaims: () => void }) {
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [limits, setLimits] = useState<UploadLimits | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const ready = uploads.filter((item) => item.state === "ready");
  const sending = uploads.some((item) => item.state === "sending");
  const done = uploads.filter((item) => item.state === "done").length;
  const refused = uploads.filter((item) => item.state === "refused").length;

  // Without limits the server still checks every file; only the early check is lost.
  useEffect(() => { getUploadLimits().then(setLimits).catch(() => {}); }, []);

  function add(files: File[]) {
    const known = new Set(uploads.filter((item) => item.state !== "done").map(({ file }) => `${file.name}/${file.size}/${file.lastModified}`));
    const added = files.filter((file) => !known.has(`${file.name}/${file.size}/${file.lastModified}`)).map((file): Upload => {
      const reason = refusal(file, limits);
      return { key: newKey(), file, state: reason ? "refused" : "ready", reason };
    });
    setUploads((current) => [...current.filter((item) => item.state !== "done"), ...added]);
  }
  function drop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    if (!sending) add(Array.from(event.dataTransfer.files));
  }
  const update = (key: string, change: Partial<Upload>) => setUploads((current) => current.map((item) => item.key === key ? { ...item, ...change } : item));

  async function send() {
    const batch = ready;
    setUploads((current) => current.map((item) => item.state === "ready" ? { ...item, state: "sending" } : item));
    const jobs: ClaimJob[] = [];
    await runAll(batch, async ({ key, file }) => {
      try {
        jobs.push(await submitClaim(file, file.name.replace(/\.pdf$/i, "").trim().slice(0, 128) || "claim", key));
        update(key, { state: "done" });
      } catch (exc) {
        update(key, { state: "refused", reason: exc instanceof Error ? exc.message : "The upload failed." });
      }
    }, 2);
    onUploaded(jobs);
  }

  return (
    <section aria-labelledby="upload-heading" className={`${card} p-5 sm:p-7`}>
      <h1 id="upload-heading" className="text-xl font-semibold tracking-tight">Upload claims</h1>
      <p className="mt-1 text-sm text-slate-600">One PDF per claim{limits ? `, up to ${formatBytes(limits.max_upload_bytes)} and ${limits.max_pdf_pages} pages` : ""}.</p>
      <div
        onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={drop}
        className={`mt-4 rounded-xl border-2 border-dashed px-4 py-12 text-center transition-colors ${dragging ? "border-brand-600 bg-brand-50" : "border-slate-300 bg-slate-50"}`}
      >
        <UploadCloud aria-hidden="true" className="mx-auto h-7 w-7 text-brand-600" />
        <p className="mt-2 text-sm text-slate-700">Drop PDFs here or</p>
        <button type="button" disabled={sending} onClick={() => input.current?.click()} className="mt-1 min-h-8 rounded px-1 text-sm font-semibold text-brand-700 underline underline-offset-4 disabled:text-slate-500">choose files</button>
        <input ref={input} aria-label="Claim PDFs" tabIndex={-1} className="sr-only" type="file" accept="application/pdf,.pdf" multiple disabled={sending}
          onChange={(event) => { add(Array.from(event.target.files ?? [])); event.target.value = ""; }} />
      </div>

      {uploads.length ? (
        <ul aria-label="Files to upload" className="mt-4 max-h-64 space-y-2 overflow-y-auto">
          {uploads.map(({ key, file, state, reason }) => (
            <li key={key} className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 text-sm ${state === "refused" ? "border-rose-200 bg-rose-50" : "border-slate-200"}`}>
              {state === "sending" ? <Loader2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-brand-600" />
                : state === "done" ? <CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                : state === "refused" ? <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
                : <FileText aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />}
              <span className="min-w-0 flex-1">
                <span className="block truncate" title={file.name}>{file.name}</span>
                <span className={`block text-xs ${state === "refused" ? "text-rose-800" : "text-slate-600"}`}>{reason ?? (state === "done" ? "Uploaded" : state === "sending" ? "Uploading…" : formatBytes(file.size))}</span>
                {state === "refused" && !refusal(file, limits) ? <button type="button" onClick={() => update(key, { state: "ready", reason: undefined })} className="mt-1 rounded text-xs font-semibold text-brand-700 underline">Try again</button> : null}
              </span>
              {state !== "sending" ? <button type="button" aria-label={`Remove ${file.name} from this list`} onClick={() => setUploads((current) => current.filter((item) => item.key !== key))} className="-mr-1 grid h-7 w-7 shrink-0 place-items-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-900"><X aria-hidden="true" className="h-4 w-4" /></button> : null}
            </li>
          ))}
        </ul>
      ) : null}
      <button type="button" onClick={send} disabled={!ready.length || sending} className={`${primaryButton} mt-4 w-full`}>
        {sending ? "Uploading…" : ready.length ? `Upload ${plural(ready.length, "claim")}` : "Upload"}
      </button>
      {done && !sending ? <button type="button" onClick={onViewClaims} className="mt-4 min-h-9 w-full rounded text-sm font-semibold text-brand-700 hover:underline">View claims</button> : null}
      <p role="status" className="sr-only">{!sending && (done || refused) ? `${plural(done, "file")} uploaded, ${refused} not accepted.` : ""}</p>
    </section>
  );
}
