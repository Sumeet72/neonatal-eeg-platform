"""Phone numbers by country. The website reads the same table, so both sides agree."""
import re

from fastapi import HTTPException

# code, country, dialling code, digits after it (pattern), example
COUNTRIES = [
    ("IN", "India", "91", r"[6-9]\d{9}", "98765 43210"),
    ("US", "United States", "1", r"[2-9]\d{2}[2-9]\d{6}", "212 555 0123"),
    ("CA", "Canada", "1", r"[2-9]\d{2}[2-9]\d{6}", "416 555 0123"),
    ("GB", "United Kingdom", "44", r"[1-37]\d{8,9}", "7400 123456"),
    ("AU", "Australia", "61", r"[2-478]\d{8}", "412 345 678"),
    ("AE", "United Arab Emirates", "971", r"(5\d{8}|[2-4679]\d{7})", "50 123 4567"),
    ("SG", "Singapore", "65", r"[3689]\d{7}", "8123 4567"),
    ("NP", "Nepal", "977", r"9[678]\d{8}", "984 1234567"),
    ("BD", "Bangladesh", "880", r"1[3-9]\d{8}", "1812 345678"),
    ("LK", "Sri Lanka", "94", r"[1-9]\d{8}", "71 234 5678"),
    ("ZZ", "Another country", "", r"[1-9]\d{7,14}", "country code and number"),
]
TABLE = {c[0]: c for c in COUNTRIES}


def public():
    return [dict(zip(("code", "name", "dial", "pattern", "example"), c)) for c in COUNTRIES]


def clean_phone(text):
    """"IN:98765 43210" -> "+91 9876543210". Raises ValueError with a helpful message."""
    text = (text or "").strip()
    if not text:
        return ""
    country, _, number = text.partition(":")
    if country not in TABLE:
        raise ValueError("Choose a country for the phone number.")
    _, name, dial, pattern, example = TABLE[country]
    digits = re.sub(r"[\s()\-.]", "", number).removeprefix("+")
    if not digits:
        return ""
    if country != "ZZ":
        if not re.fullmatch(pattern, digits):          # allow +91... and 0... as typed
            digits = digits.removeprefix(dial) if digits.startswith(dial) else digits.removeprefix("0")
    if not re.fullmatch(pattern, digits):
        raise ValueError(f"Enter a valid phone number for {name}, for example {example}."
                         if dial else "Enter the country code and number, 8 to 15 digits.")
    return f"+{dial} {digits}".replace("+ ", "+")


def field_errors(errors):
    """A 422 answer in the usual format, so that the website can mark each field."""
    if errors:
        raise HTTPException(422, [{"loc": ["body", k], "msg": v} for k, v in errors.items()])
