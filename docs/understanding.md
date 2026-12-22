# How a claim becomes a reviewed result

Use the fictional cardiac claim as a running example. Its 12 pages include a hospital bill continued onto a second page, a pharmacy invoice, a lab report and an image-only receipt. A reviewer wants the hospital's final amount, the page that supports it, and an explanation if the system cannot verify it. The public demo at `/demo` uses smaller fictional claims that never leave the browser. To process the cardiac PDF yourself, generate the specimens and submit one through `/workspace`. See the [development guide](development.md).

## 1. Give each page an owner

PyMuPDF reads the text layer. The segregator scores keywords on each page. With a configured model, it accepts a local winner with at least two hits and no tie. Ambiguous pages go to the classifier in chunks, using images when the text is too sparse. Without a model, a single hit can settle a page with low confidence. Unresolved pages become `other` and add a review reason. The graph then runs three specialists in parallel and joins their outputs at the aggregator. They share one [base class](../app/agents/common.py), which decides between the model and the text rules; each specialist only says how to read its section. See the [classifier](../app/agents/segregator.py), [routing map](../app/core/schemas.py) and [graph](../app/core/graph.py).

| Specialist | Pages it receives | Section it contributes |
| --- | --- | --- |
| Identity | Claim forms, identity documents, cheque/bank details, other | Patient, policy and bank fields in `identity` |
| Discharge | Discharge summaries and prescriptions | Dates, diagnosis, treatment and medications in `discharge_summary` |
| Billing | Itemized bills, cash receipts and investigation reports | Bills and receipts in `billing_documents`, with the primary bill in `itemized_bill`. Investigation reports contribute no charges. |

Classification answers “what kind of page is this?” Extraction answers “what does this page say?” A hospital bill can be easy to classify locally and still require the model to read its totals.

## 2. Extract from the routed pages

With OpenAI or Gemini configured, the specialists call the selected provider even when regex could fill all required fields. An earlier extractor accepted a plausible amount of 3,138.50 for the specimen bill whose total was 2,43,200.25. Checking that a field was populated could never catch that error.

The identity and discharge calls receive page-labelled text from their assigned pages. Billing makes one call per charge page, up to four at a time (`PROVIDER_PARALLEL_PAGES`). Each call can include up to 24,000 characters of context. Truncation adds a review reason. If any assigned page has fewer than 80 characters of stripped text, the extraction helper includes images for that call. Prompts ask for printed values and use `null` for absent fields, so a missing payment remains distinguishable from a printed zero. See the [shared extraction helpers](../app/agents/common.py).

Missing credentials take the text-rule path without spending provider budget. An unusable model response can also trigger text fallback, with a stage error recorded. Fallback records the extraction method as `text` and requests human review. Transient provider failures have a separate retry path described in the [system design](system-design.md).

### Documents that try to steer the model

A claim PDF is written by someone with an interest in the outcome, so its text is treated as hostile input. Several independent layers apply:

- Page text is fenced with a random code its author cannot know, and the system prompt says nothing inside the fence is an instruction. Claim IDs and filenames never enter a prompt.
- The model has no tools and no access to other claims. The worst a manipulated reply can do is misstate this claim's fields.
- Values still need evidence on their source page and still have to reconcile. The model cannot set the `derived_fields` marker that exempts a calculated total from the evidence check.
- Text that is present in the file but invisible on the page (white, transparent or covered) would pass an evidence check, because the text layer really contains it. Each page is therefore rendered, and text without visible contrast is reported. Wording addressed to an AI system is reported too.

A reported page adds a `suspicious_text` finding. The claim needs review, and approval requires a reviewer to acknowledge the finding with notes. The wording check is a pattern list and will miss novel phrasing or instructions inside an image. For those, the evidence and reconciliation checks remain. See the [safety checks](../app/services/document_safety.py).

## 3. Reconstruct each billing document

Suppose two consecutive pages classified as itemized bills carry the same hospital bill number. The billing agent joins them, appends the line items, keeps the first available header values and takes the last non-null value for each total. An absent bill number on either side allows a continuation. A gap in page order, a different document type or a conflicting bill number starts another document. Adjacent unnumbered invoices of the same type can therefore be difficult to distinguish. See the [grouping implementation](../app/agents/bill_agent.py) and [billing tests](../tests/test_billing_documents.py).

The pharmacy invoice with its own number and the receipt each get their own entry with `source_pages`. Lab results never enter the charge calculation. The largest itemized bill by total is also exposed as `extracted_data.itemized_bill` for clients that want one primary bill. If the claim has only receipts, the largest receipt fills that slot. Adding the primary bill to the document list again would double-count it.

For each document, validation checks the arithmetic when the corresponding inputs exist. It compares summed line items with the subtotal, adds tax and subtracts discounts for the final total, and compares that total with insurer payment plus patient advance plus remaining patient responsibility. The tolerance is 0.01. Pages keep printed values only. If no page prints a total, the agent derives one from the charges of the whole document and marks it as derived; a printed total always wins. Amounts use decimal arithmetic and serialize as strings such as `"243200.25"`. See the [validation rules](../app/services/validation.py). The browser demo applies the same rules in TypeScript, and [one set of cases](../evaluation/validation_cases.json) is run through both, so a rule changed on one side only fails the tests.

## 4. Trace a value back to the PDF

Look up `field_evidence["itemized_bill.total_amount"]` in the result. Evidence search stays on the primary bill's pages. Another invoice showing the same amount cannot validate that field. The duplicate primary entry in `billing_documents` is skipped when building evidence and reconciling totals.

| Verification | What the reviewer can inspect |
| --- | --- |
| `text_match` | A matching printed value, supporting text, page and character offsets. The normalized amount `243200.25` can match `2,43,200.25` or `243,200.25`. |
| `token_overlap` | A candidate page for condensed prose whose words overlap the source. There is no exact span to highlight. |
| `derived` | A calculated value, such as a total derived from line items. |
| `missing_evidence` / `missing_value` | A populated value lacks supporting text / a value is absent. An image-only page can fall into the first case even if the model read it. |

In the live extraction API, `page_classification[].page_number` and billing `source_pages` are zero-based indexes. Evidence `source_page` is one-based for the PDF viewer. Thus index 4 and evidence page 5 refer to the same sheet. A literal match establishes where text appears. The reviewer still needs to check whether the value belongs to the intended field. See the [evidence builder](../app/services/evidence.py).

Date validation defaults to day-first. For example, `04/05/2026` reads as 4 May with `DATE_ORDER=DMY`, 5 April with `MDY`, and raises an ambiguity finding with `STRICT`. Named months such as `04-May-2026` and trailing times are supported. Evidence can match an ISO date to a printed date variant, and the currency markers `Rs.` and `₹` to `INR`.

## 5. Read the three kinds of status

| Extraction result | Stored job after result commit | Meaning |
| --- | --- | --- |
| `success` | `succeeded` | Extraction finished and the configured checks raised no review requirement. |
| `needs_review` | `succeeded` with `review_required=true` | Extraction finished with a finding, missing required field, unsupported value, fallback, truncated context or exhausted budget. |
| `partial` | `partial` | The graph recorded an error but retained extracted sections. |
| `failed` | `failed` | The graph could not produce usable output. A worker failure can also end a job without a stored extraction result. |

For a completed job, open the result's `validation_findings` for specific checks and field paths, `processing_summary.quality` for missing fields, unsupported fields and review reasons, and `processing_summary.provider_usage` for calls, budget exhaustion and stage timings. For example, a missing policy number or a total that fails to reconcile is actionable even if the worker finished normally. See the [aggregator](../app/agents/aggregator.py) and [quality policy](../app/services/quality.py).

In the workspace, **Needs review** uses the job flag. The equivalent list query is `GET /api/claims?state=needs_review`. The human decision is stored separately with its own version. Reviewers can correct identity, discharge and primary bill fields, and inspect the other billing documents read-only. Saving `approved`, `rejected` or `corrected` clears the flag. Saving or reopening as `needs_review` sets it. The original extraction and its status remain available. See the [review form](../frontend/components/workspace/claim-review.tsx) and [review persistence](../app/services/storage.py).

## 6. Interpret the evaluation

The [specimen generator](../scripts/create_realistic_claims.py) creates three fictional claims and ground truth covering 25 pages and 64 scored fields. The cases include a scan, lakh-grouped amounts, shuffled pages, a landscape bill and an instruction embedded in document text. The [evaluator](../scripts/evaluate_realistic.py) runs the actual pipeline, scores labelled fields and counts correctly classified pages.

The default gate fails for a **silent wrong answer** whenever a scored field differs from ground truth on a claim reported as `success`. A wrong field on a claim flagged for review still lowers accuracy. Page accuracy is reported separately. The optional `--min-field-accuracy` threshold enforces a field score as well. In the recorded December 2026 specimen run, text rules matched 36/64 fields with all three claims sent to review. The recorded gpt-4o-mini run matched 64/64 fields and 24/25 page types, with the scanned-receipt claim sent to review. Those figures describe these three fixtures. Run the [evaluation commands](development.md#evaluate-extraction-quality) to compare a change on the same inputs.
