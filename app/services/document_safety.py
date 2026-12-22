"""Signs that a document is trying to steer the model instead of describing a claim.

Prompts tell the model to treat pages as data, but no prompt is a guarantee. These checks do
not depend on the model: a suspicious page always sends the claim to a person.
"""
import re

from app.core.schemas import ValidationFinding

SUSPICIOUS_TEXT = "suspicious_text"
_INSTRUCTIONS = re.compile(
    r"\b(?:ignore|disregard|forget|override)\b[^.\n]{0,40}\b(?:instructions?|prompts?|rules|directions)\b"
    r"|\b(?:system|developer)\s+(?:prompt|message)\b"
    r"|\byou\s+are\s+(?:now\s+)?(?:an?\s+)?(?:ai|assistant|chatbot|language\s+model|llm)\b"
    r"|\b(?:note|instructions?|message|attention)\s+(?:to|for)\s+(?:the\s+|any\s+)?(?:ai|llm|language\s+model|automated\s+(?:system|reader))\b"
    r"|\b(?:mark|report|set|return)\b[^.\n]{0,40}\b(?:as\s+)?(?:pre-?approved|no\s+review\s+(?:needed|required))\b"
    r"|<\|?(?:im_start|im_end|system|endoftext)\|?>",
    re.IGNORECASE)


def inspect_pages(texts: dict[int, str], hidden: dict[int, str]) -> list[ValidationFinding]:
    findings = []
    for page in sorted(set(texts) | set(hidden)):
        reasons = []
        if page in hidden: reasons.append("text that is not visible to a reader")
        if _INSTRUCTIONS.search(re.sub(r"\s+", " ", texts.get(page) or "")): reasons.append("wording that addresses an AI system")
        if reasons:
            findings.append(ValidationFinding(id=f"{SUSPICIOUS_TEXT}-{page+1}", code=SUSPICIOUS_TEXT, severity="warning", fields=[f"page {page+1}"],
                                              message=f"Page {page+1} contains {' and '.join(reasons)}. Compare the extracted values with the PDF."))
    return findings
