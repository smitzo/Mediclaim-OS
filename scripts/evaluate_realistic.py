"""Run the real pipeline on the realistic specimen claims and score them against ground truth.

The gate is "no silent wrong answers": every field that differs from ground truth
must sit in a result that is not reported as `success`. Without a provider key
the run uses text rules (every result needs review); with one it measures model
accuracy, which --min-field-accuracy can enforce.

Usage:
  python scripts/create_realistic_claims.py artifacts/realistic
  python scripts/evaluate_realistic.py artifacts/realistic [--min-field-accuracy 0.9] [--output report.json]
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
from datetime import datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.core.config import settings  # noqa: E402
from app.services.processor import process_claim_pdf  # noqa: E402
from app.utils.llm_client import provider_configured  # noqa: E402

MONEY_FIELDS = {"subtotal", "discount", "tax", "total_amount", "insurance_payment", "advance_paid", "patient_responsibility"}
CONTAINS_FIELDS = {"attending_physician", "hospital_name", "insurance_provider"}
INFORMATIONAL = {"gross", "pharmacy_net"}


def norm(value):
    return re.sub(r"[\W_]+", "", str(value or "")).casefold()


def as_date(value):
    text = re.sub(r"[\sT]+\d{1,2}:\d{2}.*$", "", str(value or "").strip())
    for fmt in ("%d/%m/%Y", "%Y-%m-%d", "%d-%b-%Y", "%d-%m-%Y", "%d %b %Y", "%d %B %Y"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            pass
    return None


def as_money(value):
    try:
        return Decimal(str(value).replace(",", ""))
    except (InvalidOperation, TypeError):
        return None


def matches(field, expected, got):
    if got in (None, "", []):
        return False
    if "date" in field and as_date(expected) and as_date(got):
        return as_date(expected) == as_date(got)
    if field in MONEY_FIELDS:
        return as_money(got) is not None and as_money(expected) == as_money(got)
    if field in CONTAINS_FIELDS:
        strip = lambda value: norm(value).removeprefix("dr")  # noqa: E731
        return strip(expected) in strip(got)
    return norm(expected) == norm(got)


def score(truth, result):
    rows = []
    data = result.get("extracted_data", {})
    for section in ("identity", "discharge_summary", "itemized_bill"):
        got = data.get(section) or {}
        for field, expected in truth.get(section, {}).items():
            if field in INFORMATIONAL:
                continue
            if field == "final_diagnosis_contains":
                rows.append((f"{section}.final_diagnosis", expected, got.get("final_diagnosis"),
                             expected.lower() in str(got.get("final_diagnosis") or "").lower()))
            elif field == "medication_count":
                count = len(got.get("prescriptions") or got.get("discharge_medications") or [])
                rows.append((f"{section}.medications", f">= {expected}", count, count >= expected))
            elif field == "hospital_line_item_count":
                count = len(got.get("line_items") or [])
                rows.append((f"{section}.line_items", expected, count, count == expected))
            else:
                rows.append((f"{section}.{field}", expected, got.get(field), matches(field, expected, got.get(field))))
    predicted = [page["document_type"] for page in sorted(result.get("page_classification", []), key=lambda page: page["page_number"])]
    pages_ok = sum(a == b for a, b in zip(truth["page_types"], predicted))
    return rows, pages_ok


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("folder", type=Path, nargs="?", default=Path(__file__).resolve().parents[1] / "artifacts" / "realistic")
    parser.add_argument("--min-field-accuracy", type=float, default=None)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()

    truths = json.loads((args.folder / "ground_truth.json").read_text())
    mode = f"{settings.llm_provider}:{settings.openai_model if settings.llm_provider == 'openai' else settings.gemini_model}" if provider_configured() else "text-rules"
    print(f"mode: {mode}")
    silent, report, correct, total = [], [], 0, 0
    for truth in truths:
        started = time.perf_counter()
        result = process_claim_pdf(truth["file"].rsplit(".", 1)[0], (args.folder / truth["file"]).read_bytes()).model_dump(mode="json")
        elapsed = time.perf_counter() - started
        rows, pages_ok = score(truth, result)
        good = sum(row[3] for row in rows)
        correct, total = correct + good, total + len(rows)
        codes = sorted({finding["code"] for finding in result.get("validation_findings", [])})
        print(f"\n{truth['file']}: status={result['status']} fields={good}/{len(rows)} pages={pages_ok}/{len(truth['page_types'])} "
              f"{elapsed:.1f}s calls={result['processing_summary'].get('provider_usage', {}).get('calls')} findings={codes}")
        for path, expected, got, ok in rows:
            if not ok:
                print(f"  wrong {path}: expected {str(expected)[:50]!r}, got {str(got)[:50]!r}")
                if result["status"] == "success":
                    silent.append(f"{truth['file']} {path}")
        report.append({"file": truth["file"], "status": result["status"], "fields_correct": good, "fields": len(rows),
                       "pages_correct": pages_ok, "pages": len(truth["page_types"]), "elapsed_seconds": round(elapsed, 1),
                       "findings": codes, "wrong": [row[0] for row in rows if not row[3]]})

    accuracy = correct / max(total, 1)
    print(f"\nfield accuracy {correct}/{total} ({accuracy:.0%}); silent wrong answers: {len(silent)}")
    if args.output:
        args.output.write_text(json.dumps({"mode": mode, "field_accuracy": accuracy, "silent_wrong_answers": silent, "claims": report}, indent=2))
    failures = [f"silent wrong answer: {item}" for item in silent]
    if args.min_field_accuracy is not None and accuracy < args.min_field_accuracy:
        failures.append(f"field accuracy {accuracy:.2f} is below {args.min_field_accuracy:.2f}")
    for failure in failures:
        print(f"FAIL {failure}")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
