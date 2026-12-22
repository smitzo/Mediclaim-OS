"""
PDF Utilities
=============
Helpers for rendering PDF pages to base64 PNGs and extracting text.
Uses PyMuPDF (fitz).
"""

from __future__ import annotations
import base64
import logging
from functools import wraps
from threading import RLock
import fitz  # PyMuPDF
from app.core.config import settings

logger = logging.getLogger(__name__)
# PyMuPDF is not thread-safe, and the agents and API requests run in threads.
_PDF_LOCK = RLock()
# Grey-level spread under a piece of text below which a reader cannot see it.
_VISIBLE_CONTRAST = 16


def _exclusive(function):
    @wraps(function)
    def locked(*args, **kwargs):
        with _PDF_LOCK:
            return function(*args, **kwargs)
    return locked


@_exclusive
def find_hidden_text(pdf_bytes: bytes) -> dict[int, str]:
    """Text that is in the PDF but not visible on the rendered page, by 0-indexed page.

    White, transparent or covered text is read by software and by the model while a person sees
    nothing. The page is rendered and each text span's area is checked for any contrast. Text laid
    over a scan by OCR passes, because the scanned words show through.
    """
    hidden: dict[int, str] = {}
    with fitz.open(stream=pdf_bytes, filetype="pdf") as doc:
        for page in doc:
            spans = [span for block in page.get_text("dict", flags=fitz.TEXTFLAGS_TEXT)["blocks"]
                     for line in block.get("lines", []) for span in line["spans"] if len(span["text"].strip()) > 1]
            if not spans: continue
            pixmap = page.get_pixmap(colorspace=fitz.csGRAY, alpha=False)
            samples, stride = pixmap.samples, pixmap.stride
            found = []
            for span in spans:
                # Text coordinates ignore page rotation; the rendered page does not.
                area = fitz.Rect(span["bbox"]) * page.rotation_matrix
                left, right = max(0, int(area.x0)), min(pixmap.width, int(area.x1)+1)
                top, bottom = max(0, int(area.y0)), min(pixmap.height, int(area.y1)+1)
                rows = [samples[y*stride+left:y*stride+right] for y in range(top, bottom)] if right > left else []
                if not rows or max(map(max, rows))-min(map(min, rows)) < _VISIBLE_CONTRAST:
                    found.append(span["text"].strip())
            if found: hidden[page.number] = " ".join(found)[:2000]
    return hidden


@_exclusive
def get_page_count(pdf_bytes: bytes) -> int:
    """Return the total number of pages in the PDF."""
    with fitz.open(stream=pdf_bytes, filetype="pdf") as doc:
        if doc.is_encrypted: raise ValueError("Encrypted PDFs are unsupported.")
        if not doc.page_count: raise ValueError("PDF has no pages.")
        if doc.page_count > settings.max_pdf_pages: return doc.page_count
        for page in doc:
            if page.rect.width * page.rect.height * (120 / 72)**2 > settings.max_render_pixels:
                raise ValueError("PDF page dimensions exceed rendering limits.")
        return doc.page_count


@_exclusive
def render_selected_pages_to_base64(
    pdf_bytes: bytes,
    pages: list[int] | range | set[int],
    dpi: int = 120,
) -> dict[int, str]:
    """Render only selected PDF pages to base64 PNG strings."""
    result: dict[int, str] = {}
    zoom = dpi / 72.0  # fitz uses 72 dpi as baseline
    matrix = fitz.Matrix(zoom, zoom)

    with fitz.open(stream=pdf_bytes, filetype="pdf") as doc:
        for page_num in sorted(set(pages)):
            if page_num < 0 or page_num >= doc.page_count:
                logger.warning("Skipping out-of-range page render request: %d", page_num)
                continue
            page = doc[page_num]
            if page.rect.width * page.rect.height * zoom**2 > settings.max_render_pixels:
                raise ValueError("PDF page exceeds rendering limits.")
            pixmap = page.get_pixmap(matrix=matrix, alpha=False)
            png_bytes = pixmap.tobytes("png")
            result[page_num] = base64.b64encode(png_bytes).decode("utf-8")
            logger.debug("Rendered page %d (%d bytes PNG)", page_num, len(png_bytes))

    return result


@_exclusive
def extract_page_texts(pdf_bytes: bytes) -> dict[int, str]:
    """
    Extract plain text from every page of a PDF.

    Parameters
    ----------
    pdf_bytes : bytes

    Returns
    -------
    dict mapping 0-indexed page number → extracted text string
    """
    result: dict[int, str] = {}

    with fitz.open(stream=pdf_bytes, filetype="pdf") as doc:
        for page_num in range(doc.page_count):
            page = doc[page_num]
            text = page.get_text("text")
            if len(text) > settings.max_page_text_chars: raise ValueError("PDF page text exceeds the configured limit.")
            result[page_num] = text.strip()

    return result
