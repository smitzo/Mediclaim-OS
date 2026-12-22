"use client";

import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { field, primaryButton, secondaryButton } from "@/components/ui";
import { ClaimResponse, ClaimReview, FieldEvidence, ReviewStatus, getClaimDocument } from "@/lib/api";
import { ChargeSources, Draft, chargeSources, chargesOf, corrections, createDraft, sameValue, setPath, withCharges } from "@/lib/claim-draft";
import { correctedData } from "@/lib/claim-export";
import { claimSections } from "@/lib/claim-fields";
import { fieldLabel, formatDateTime, fullFieldLabel, sectionLabels } from "@/lib/claim-format";
import type { ClaimsSource } from "@/lib/claims-source";
import { ApiError } from "@/lib/http";
import { SamplePage } from "./sample-page";

// Values the pipeline adds, not values printed on the document.
const HIDDEN = new Set(["extra_fields", "source_pages", "document_type"]);
const EMPTY_CHARGE = { date: null, description: "", quantity: null, unit_price: null, amount: null };
const decisions: Array<[ReviewStatus, string]> = [["needs_review", "Still needs review"], ["corrected", "Corrected"], ["approved", "Approved"], ["rejected", "Rejected"]];

function leaves(value: unknown, path: string): Array<[string, unknown]> {
  if (Array.isArray(value)) return value.flatMap((item, index) => leaves(item, `${path}.${index}`));
  if (value && typeof value === "object") return Object.entries(value).filter(([key]) => !HIDDEN.has(key)).flatMap(([key, item]) => leaves(item, `${path}.${key}`));
  return [[path, value]];
}

export function ClaimReviewForm({ jobId, store, result, review, canReview, onSaved, onDirtyChange }: {
  jobId: string; store: ClaimsSource; result: ClaimResponse; review: ClaimReview; canReview: boolean; onSaved: (review: ClaimReview) => void; onDirtyChange: (dirty: boolean) => void;
}) {
  const original = useMemo(() => createDraft(result.extracted_data), [result]);
  const [draft, setDraft] = useState(() => createDraft(correctedData(result, review)));
  const [current, setCurrent] = useState(review);
  const [saved, setSaved] = useState(() => ({ data: draft, review }));
  // Which extracted charge each row came from, so evidence stays right after rows are added or removed.
  const [origins, setOrigins] = useState<ChargeSources>(() => chargeSources(review, original, draft));
  const [page, setPage] = useState(1);
  const [source, setSource] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const findings = current.version ? current.validation_findings ?? [] : result.validation_findings ?? [];
  const flagged = new Set(findings.flatMap((finding) => finding.fields));

  const dirty = canReview && (!sameValue(draft, saved.data) || current.status !== saved.review.status || current.notes !== saved.review.notes
    || current.acknowledged_findings.join() !== saved.review.acknowledged_findings.join());
  useEffect(() => { onDirtyChange(dirty); return () => onDirtyChange(false); }, [dirty, onDirtyChange]);

  const edit = useCallback((change: (data: Draft) => Draft) => { setMessage(""); setDraft(change); }, []);
  const setValue = useCallback((path: string, value: string) => {
    edit((data) => setPath(data, path.split("."), value === "" && !path.endsWith(".description") ? null : value));
  }, [edit]);
  function addCharge() {
    edit((data) => withCharges(data, [...chargesOf(data), EMPTY_CHARGE]));
    setOrigins((value) => [...value, null]);
  }
  function removeCharge(index: number) {
    edit((data) => withCharges(data, chargesOf(data).filter((_, position) => position !== index)));
    setOrigins((value) => value.filter((_, position) => position !== index));
  }
  function evidenceFor(path: string) {
    const charge = /^itemized_bill\.line_items\.(\d+)(\..+)$/.exec(path);
    if (!charge) return result.field_evidence?.[path];
    const origin = origins[Number(charge[1])];
    return origin === null || origin === undefined ? undefined : result.field_evidence?.[`itemized_bill.line_items.${origin}${charge[2]}`];
  }

  function accept(next: ClaimReview) {
    const data = createDraft(correctedData(result, next));
    setCurrent(next); setDraft(data); setSaved({ data, review: next }); setOrigins(chargeSources(next, original, data)); setConflict(false); setError("");
    onSaved(next);
  }
  async function save() {
    setSaving(true); setError(""); setMessage("");
    try {
      const changes = corrections(original, draft);
      accept(await store.saveReview(jobId, {
        status: current.status, notes: current.notes, corrected_data: changes, charge_sources: changes.itemized_bill?.line_items ? origins : null, expected_version: current.version,
        result_version: current.result_version, acknowledged_findings: current.acknowledged_findings,
      }));
      setMessage("Review saved.");
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "The review could not be saved.");
      setConflict(exc instanceof ApiError && exc.status === 409);
    } finally { setSaving(false); }
  }
  async function reload() {
    try { const latest = await store.review(jobId); if (latest) accept(latest); }
    catch (exc) { setError(exc instanceof Error ? exc.message : "The saved review could not be loaded."); }
  }

  const show = useCallback((path: string, next: number) => { setSource(path); setPage(next); }, []);
  const input = ([path, value]: [string, unknown]) => (
    <ReviewField key={path} path={path} value={value} evidence={evidenceFor(path)} disabled={!canReview} flagged={flagged.has(path)} selected={source === path} onChange={setValue} onShow={show} />
  );

  const evidenceText = source ? evidenceFor(source)?.supporting_text : "";
  return (
    <section aria-labelledby="review-heading" className="mt-8 border-t border-slate-200 pt-6">
      <h2 id="review-heading" className="text-lg font-semibold tracking-tight">{canReview ? "Compare with the PDF" : "Extracted values and PDF"}</h2>
      <p className="mt-1 text-sm text-slate-600">
        {canReview ? "Select a field to open the page its value came from." : "Your role can view this review but not change it."}
        {current.version ? ` Last saved by ${current.reviewer ?? "a reviewer"}, ${formatDateTime(current.updated_at)}.` : ""}
      </p>
      <div className="mt-4 grid gap-5 lg:grid-cols-2">
        <div className="min-w-0">
          {store.sample ? <SamplePage claim={store.sample(jobId)} page={page} source={source} onPage={(next) => { setPage(next); setSource(""); }} /> : <PdfPage jobId={jobId} page={page} />}
          {source ? <p aria-live="polite" className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-sm leading-6 text-slate-700"><strong className="font-semibold">{fieldLabel(source)}, page {page}:</strong> <span className="whitespace-pre-wrap break-words">{evidenceText || "Matched by wording on this page."}</span></p> : null}
        </div>
        <div className="max-h-[640px] min-w-0 space-y-6 overflow-y-auto pr-1">
          {claimSections.map((section) => {
            const { line_items: _, ...values } = draft[section];
            return (
              <fieldset key={section} className="min-w-0">
                <legend className="text-sm font-semibold">{sectionLabels[section]}</legend>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">{leaves(values, section).map(input)}</div>
                {section === "itemized_bill" ? <>
                  {chargesOf(draft).map((charge, index) => (
                    <fieldset key={index} className="mt-4 rounded-xl border border-slate-200 p-3">
                      <legend className="px-1 text-xs font-semibold text-slate-700">Charge {index + 1}</legend>
                      <div className="grid gap-3 sm:grid-cols-2">{leaves(charge, `itemized_bill.line_items.${index}`).map(input)}</div>
                      {canReview ? <button type="button" onClick={() => removeCharge(index)} aria-label={`Remove charge ${index + 1}`} className="mt-3 inline-flex min-h-8 items-center gap-1.5 rounded text-xs font-semibold text-rose-800 hover:underline"><Trash2 aria-hidden="true" className="h-3.5 w-3.5" /> Remove</button> : null}
                    </fieldset>
                  ))}
                  {canReview ? <button type="button" onClick={addCharge} className={`${secondaryButton} mt-4`}><Plus aria-hidden="true" className="h-4 w-4" /> Add charge</button> : null}
                </> : null}
              </fieldset>
            );
          })}
        </div>
      </div>

      {findings.length ? (
        <fieldset className="mt-6">
          <legend className="text-sm font-semibold">Problems found ({findings.length})</legend>
          {canReview ? <p className="mt-1 text-sm text-slate-600">Correct missing or conflicting values before approving. Tick any other problem once you have checked it, and add a note.</p> : null}
          <div className="mt-3 max-h-72 space-y-2 overflow-y-auto">
            {findings.map((finding) => (
              <label key={finding.id} className="flex gap-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-950">
                <input type="checkbox" disabled={!canReview} checked={current.acknowledged_findings.includes(finding.id)} className="mt-0.5 h-4 w-4 shrink-0 accent-brand-700"
                  onChange={(event) => { setMessage(""); setCurrent({ ...current, acknowledged_findings: event.target.checked ? [...current.acknowledged_findings, finding.id] : current.acknowledged_findings.filter((id) => id !== finding.id) }); }} />
                <span className="min-w-0 break-words">{finding.message} <span className="block text-xs text-amber-900">{finding.fields.map(fullFieldLabel).join(", ")}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}

      <div className="mt-6 grid gap-4 sm:grid-cols-[220px_minmax(0,1fr)_auto] sm:items-end">
        <label className="text-sm font-medium text-slate-800">Decision
          <select disabled={!canReview} value={current.status} onChange={(event) => { setMessage(""); setCurrent({ ...current, status: event.target.value as ReviewStatus }); }} className={`${field} mt-1.5 h-10`}>{decisions.map(([status, label]) => <option key={status} value={status}>{label}</option>)}</select>
        </label>
        <label className="text-sm font-medium text-slate-800">Notes
          <input disabled={!canReview} value={current.notes} maxLength={5000} onChange={(event) => { setMessage(""); setCurrent({ ...current, notes: event.target.value }); }} className={`${field} mt-1.5 h-10`} />
        </label>
        {canReview ? <button type="button" disabled={saving || conflict} onClick={save} className={primaryButton}>{saving ? "Saving…" : "Save review"}</button> : null}
      </div>
      <p role="status" className="mt-3 text-sm text-slate-700">{message || (dirty ? "You have unsaved changes." : "")}</p>
      {error ? <p role="alert" className="mt-2 text-sm text-rose-800">{error}</p> : null}
      {conflict ? (
        <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm leading-6 text-amber-950">
          <p>Someone else saved this claim first. Your changes are still shown above; note any you want to keep before loading the saved version.</p>
          <button type="button" onClick={reload} className={`${secondaryButton} mt-3`}>Load saved version</button>
        </div>
      ) : null}
    </section>
  );
}

/** One value beside the page it was read from. Memoised: a long bill has hundreds, and typing changes one. */
const ReviewField = memo(function ReviewField({ path, value, evidence, disabled, flagged, selected, onChange, onShow }: {
  path: string; value: unknown; evidence?: FieldEvidence; disabled: boolean; flagged: boolean; selected: boolean; onChange: (path: string, value: string) => void; onShow: (path: string, page: number) => void;
}) {
  const label = fieldLabel(path);
  const id = `field-${path}`;
  const page = evidence?.source_page;
  const text = value === null || value === undefined ? "" : String(value);
  const long = text.length > 70;
  const shared = {
    id, disabled, value: text,
    onChange: (event: { target: { value: string } }) => onChange(path, event.target.value),
    onFocus: () => { if (page) onShow(path, page); },
    className: `${field} mt-1 ${long ? "py-2 leading-5" : "h-10"} ${flagged ? "!border-amber-500 !bg-amber-50" : ""}`,
  };
  const note = evidence?.verification === "derived" ? "Calculated" : value !== null && value !== "" ? "No source found" : "";
  return (
    <div>
      <div className="flex min-h-6 items-center justify-between gap-2 text-xs">
        <label htmlFor={id} className="font-medium text-slate-700">{label}</label>
        {page ? <button type="button" aria-label={`Show page ${page} for ${label}`} aria-pressed={selected} onClick={() => onShow(path, page)} className="min-h-6 shrink-0 rounded px-1 font-semibold text-brand-700 hover:underline">Page {page}</button>
          : note ? <span className="shrink-0 text-slate-600">{note}</span> : null}
      </div>
      {long ? <textarea rows={3} {...shared} /> : <input inputMode={/amount|price|quantity|subtotal|tax|discount|payment$|paid|responsibility/.test(path) && !path.endsWith("payment_method") ? "decimal" : undefined} {...shared} />}
    </div>
  );
});

function PdfPage({ jobId, page }: { jobId: string; page: number }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    getClaimDocument(jobId, controller.signal)
      .then((blob) => { if (!controller.signal.aborted) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); } })
      .catch((exc) => { if (!controller.signal.aborted) setError(exc instanceof Error ? exc.message : "The PDF could not be opened."); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [jobId]);

  const frame = "h-[420px] w-full rounded-xl border border-slate-300 bg-slate-100 sm:h-[600px]";
  if (error) return <div role="alert" className={`${frame} grid place-items-center px-6 text-center text-sm text-slate-700`}>{error}</div>;
  if (!url) return <div role="status" className={`${frame} grid place-items-center text-sm text-slate-700`}><span className="flex items-center gap-2"><Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> Opening PDF…</span></div>;
  // A new key per page: browsers do not reliably move an open PDF when only the fragment changes.
  return <>
    <iframe key={page} title={`Claim PDF, page ${page}`} src={`${url}#page=${page}&navpanes=0`} className={frame} />
    <a href={`${url}#page=${page}`} target="_blank" rel="noopener" className="mt-2 inline-block rounded text-sm font-semibold text-brand-700 hover:underline">Open PDF in a new tab</a>
  </>;
}
