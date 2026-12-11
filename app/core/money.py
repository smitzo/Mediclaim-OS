"""Money v2: finite decimal strings, two places, ROUND_HALF_UP; unknown currency stays null."""
import re
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Annotated
from pydantic import BeforeValidator

CENT = Decimal("0.01")
TOLERANCE = Decimal("0.01")


# Western (243,200.25) or Indian lakh (2,43,200.25) grouping; the last group always has 3 digits.
_GROUPED = re.compile(r"-?(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d+)?")
_CURRENCY_PREFIX = re.compile(r"^(?:rs\.?|inr|₹)\s*", re.IGNORECASE)


def _plain_number(text):
    """Accept '2,43,200.25', '243,200.25', 'Rs. 1,700' and plain numbers; reject anything else."""
    text = _CURRENCY_PREFIX.sub("", text.strip())
    return text.replace(",", "") if _GROUPED.fullmatch(text) else text


def money(value):
    if isinstance(value, bool): raise ValueError("Boolean is not a monetary value.")
    if isinstance(value, str): value = _plain_number(value)
    try: result = Decimal(str(value))
    except InvalidOperation as exc: raise ValueError("Invalid monetary value.") from exc
    if not result.is_finite() or abs(result) > Decimal("999999999999999"):
        raise ValueError("Monetary value is not finite or is outside the supported range.")
    return result.quantize(CENT, rounding=ROUND_HALF_UP)


Money = Annotated[Decimal, BeforeValidator(money)]
