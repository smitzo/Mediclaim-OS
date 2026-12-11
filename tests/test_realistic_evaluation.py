import json
import subprocess
import sys

import fitz

from scripts.evaluate_realistic import matches, score


def test_generator_writes_bundles_that_match_their_ground_truth(tmp_path):
    subprocess.run([sys.executable, "scripts/create_realistic_claims.py", str(tmp_path)], check=True, capture_output=True)
    truths = json.loads((tmp_path/"ground_truth.json").read_text())
    assert len(truths) == 3
    for truth in truths:
        with fitz.open(tmp_path/truth["file"]) as document:
            assert document.page_count == len(truth["page_types"])
            assert all("SPECIMEN" in page.get_text() or not page.get_text().strip() for page in document)


def test_scoring_understands_printed_forms():
    assert matches("admission_date", "03/11/2025", "2025-11-03")
    assert matches("total_amount", "243200.25", "2,43,200.25")
    assert matches("attending_physician", "Dr. Thomas Kurian", "Dr. Thomas Kurian, MD")
    assert not matches("total_amount", "243200.25", "3138.50")
    truth = {"page_types": ["itemized_bill"], "itemized_bill": {"total_amount": "10.00"}}
    rows, pages = score(truth, {"extracted_data": {"itemized_bill": {"total_amount": "9.00"}},
                                "page_classification": [{"page_number": 0, "document_type": "itemized_bill"}]})
    assert rows[0][3] is False and pages == 1
