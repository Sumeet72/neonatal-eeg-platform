"""Clinical PDF documents: EEG reports and prescriptions."""
from datetime import date
from pathlib import Path
from xml.sax.saxutils import escape
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from reportlab.graphics.shapes import Drawing, Line, PolyLine, Rect, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from .config import settings

NAVY, RED, GREY = colors.HexColor("#293f70"), colors.HexColor("#c2415d"), colors.HexColor("#c9d0dd")
SOFT, RULE, MUTED = colors.HexColor("#f1f5fd"), colors.HexColor("#dce0eb"), colors.HexColor("#56657f")
# Embedded (reportlab ships it), so the document looks the same on every computer.
FONT, BOLD = "Vera", "VeraBd"
pdfmetrics.registerFont(TTFont(FONT, "Vera.ttf"))
pdfmetrics.registerFont(TTFont(BOLD, "VeraBd.ttf"))
STYLES = getSampleStyleSheet()
BODY = ParagraphStyle("b", parent=STYLES["BodyText"], fontName=FONT, fontSize=8.8, leading=13)
SMALL = ParagraphStyle("s", parent=BODY, fontSize=7.2, leading=10, textColor=MUTED)
HEAD = ParagraphStyle("h", parent=STYLES["Heading2"], fontName=BOLD, fontSize=11, leading=15, textColor=NAVY,
                      spaceBefore=10, spaceAfter=4)
TITLE = ParagraphStyle("t", parent=STYLES["Title"], fontName=BOLD, fontSize=15.5, leading=21, textColor=NAVY,
                       alignment=0, spaceAfter=2)
WIDTH = 174 * mm
SWAP = str.maketrans({"\u2264": "<=", "\u2265": ">=", "\u2192": "->", "\u2212": "-", "\u03bc": "\u00b5",
                      "\u2009": " ", "\u202f": " ", "\u00a0": " ", "\r": ""})


def require_printable(texts):
    """The PDF font holds Western letters only. Refuse text that it would print as boxes."""
    for text in texts:
        try:
            str(text or "").translate(SWAP).encode("cp1252")
        except UnicodeEncodeError as exc:
            raise HTTPException(422, f"The PDF cannot print \u201c{exc.object[exc.start]}\u201d. "
                                     "Please use English letters in documents.") from None


def clock(seconds):
    seconds = int(round(seconds))
    return f"{seconds // 3600}:{seconds // 60 % 60:02d}:{seconds % 60:02d}"


def when(moment):
    return moment.astimezone(ZoneInfo(settings.timezone)).strftime("%d %b %Y, %H:%M")


def day(value):
    return date.fromisoformat(value).strftime("%d %b %Y") if value else "Not given"


def para(text, style=BODY):
    return Paragraph(escape(str(text if text not in (None, "") else "Not given").translate(SWAP))
                     .replace("\n", "<br/>"), style)


def table(rows, widths, header=False):
    made = Table([[para(v) for v in row] for row in rows], colWidths=[w * mm for w in widths],
                 repeatRows=int(header))
    shade = ((0, 0), (-1, 0)) if header else ((0, 0), (0, -1))
    made.setStyle(TableStyle([("BACKGROUND", *shade, SOFT), ("GRID", (0, 0), (-1, -1), .35, RULE),
                              ("VALIGN", (0, 0), (-1, -1), "TOP"), ("PADDING", (0, 0), (-1, -1), 4)]))
    return made


def patient_rows(baby):
    weeks = baby["gestational_age_weeks"]
    age = f"{weeks} weeks {baby['gestational_age_days'] or 0} days" if weeks else None
    return [["Baby", baby["full_name"]], ["Patient ID", baby["patient_id"]],
            ["Date of birth", day(baby["date_of_birth"])], ["Gestational age at birth", age]]


def letterhead(title, number, signer):
    place = ", ".join(x for x in (signer["clinic_name"], signer["clinic_address"]) if x)
    made = Table([[[Paragraph(escape(title), TITLE), para(number, SMALL)],
                   [para(signer["name"]), para(", ".join(x for x in (
                       signer["qualification"], place) if x) or "Clinic not given", SMALL)]]],
                 colWidths=[104 * mm, 70 * mm])
    made.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEBELOW", (0, 0), (-1, -1), 1, NAVY),
                              ("LEFTPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 7)]))
    return [made, Spacer(1, 4 * mm)]


def signature_block(signer):
    return KeepTogether([para("Approval", HEAD), table([
        ["Approved by", signer["name"]], ["Registration number", signer["registration_number"]],
        ["Approved on", f"{when(signer['at'])} ({settings.timezone})"]], (48, 126)),
        para("Approved electronically: the doctor signed in, confirmed the content and typed their "
             "name. This is not a certified digital signature.", SMALL)])


def build(path, story, title, footer):
    def foot(canvas, doc):
        canvas.saveState()
        canvas.setFont(FONT, 6.5)
        canvas.setFillColor(MUTED)
        canvas.drawString(18 * mm, 9 * mm, footer)
        canvas.drawRightString(A4[0] - 18 * mm, 9 * mm, f"Page {doc.page}")
        canvas.restoreState()
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    SimpleDocTemplate(str(path), pagesize=A4, title=title, leftMargin=18 * mm - 6, rightMargin=18 * mm - 6,
                      topMargin=15 * mm, bottomMargin=17 * mm).build(story, foot, foot)


def eeg_drawing(signal):
    """Traces as [minimum, maximum] envelopes, one row per channel."""
    height, left = 88 * mm, 9 * mm
    d = Drawing(WIDTH, height)
    rows = signal["channels"]
    row = (height - 7 * mm) / len(rows)
    span = signal["scale_uv"]
    for i, c in enumerate(rows):
        middle = height - (i + .5) * row
        d.add(String(0, middle - 2.5, c["name"], fontName=FONT, fontSize=7, fillColor=MUTED))
        d.add(Line(left, middle, WIDTH, middle, strokeColor=RULE, strokeWidth=.3))
        points = []
        n = len(c["points"])
        for k, v in enumerate(c["points"]):
            y = max(-2, min(2, v / span)) * row / 2
            points += [left + (WIDTH - left) * k / max(n - 1, 1), middle + y]
        d.add(PolyLine(points, strokeColor=NAVY, strokeWidth=.35))
    d.add(String(left, 1 * mm, clock(signal["start"]), fontName=FONT, fontSize=7, fillColor=MUTED))
    d.add(String(WIDTH, 1 * mm, clock(signal["start"] + signal["seconds"]), fontName=FONT, fontSize=7,
                 fillColor=MUTED, textAnchor="end"))
    return d


def band_drawing(rows):
    d = Drawing(WIDTH, len(rows) * 7 * mm)
    for i, r in enumerate(rows):
        y = (len(rows) - i - 1) * 7 * mm + 1.5 * mm
        d.add(String(0, y + 3, f"{r['band']}, {r['range']}", fontName=FONT, fontSize=7, fillColor=MUTED))
        d.add(Rect(38 * mm, y, max(.5, 112 * mm * r["share"]), 4 * mm, fillColor=NAVY, strokeColor=None))
        d.add(String(40 * mm + 112 * mm * r["share"], y + 3, f"{r['share']:.0%}", fontName=FONT, fontSize=7))
    return d


def timeline(result):
    height, base = 34 * mm, 6 * mm
    plot = height - base - 2 * mm
    d = Drawing(WIDTH, height)
    windows = result["windows"]
    step = WIDTH / max(len(windows), 1)
    for i, w in enumerate(windows):
        tall = max(w["probability"] * plot, .3) if w["usable"] else plot
        d.add(Rect(i * step, base, max(step * .9, .3), tall, strokeColor=None,
                   fillColor=(RED if w["prediction"] else NAVY) if w["usable"] else GREY))
    y = base + result["threshold"] * plot
    d.add(Line(0, y, WIDTH, y, strokeColor=colors.black, strokeWidth=.6, strokeDashArray=[3, 2]))
    d.add(String(0, 1 * mm, "0:00:00", fontName=FONT, fontSize=7, fillColor=MUTED))
    d.add(String(WIDTH, 1 * mm, clock(windows[-1]["end_second"]), fontName=FONT, fontSize=7, fillColor=MUTED,
                 textAnchor="end"))
    return d


def make_eeg_report(path, report, baby):
    facts, signer = report["facts"], report["signature"]
    label = f"{report['report_no']}, version {report['version']}"
    story = letterhead("Neonatal EEG report", label, signer)
    story += [table(patient_rows(baby), (48, 126)), para("Recording", HEAD),
              table(facts["recording"], (48, 126))]
    for key, title in SECTIONS:
        if key == "limitations":
            continue
        story += [para(title, HEAD), para(report["sections"].get(key))]
        if key == "frequency" and facts["bands"]:
            story += [table([["Band", "Range", "Power (\u00b5V\u00b2)", "Amplitude, RMS (\u00b5V)", "Share"]] + [
                [r["band"], r["range"], f"{r['power_uv2']:.1f}", f"{r['rms_uv']:.1f}",
                 f"{r['share']:.0%}"] for r in facts["bands"]], (28, 32, 38, 46, 30), True),
                para(facts["bands_note"], SMALL)]
            if report["include_charts"]:
                story += [Spacer(1, 2 * mm), band_drawing(facts["bands"])]
        if key == "observations" and report["include_charts"]:
            if report.get("signal"):
                story += [KeepTogether([Spacer(1, 2 * mm), eeg_drawing(report["signal"]), para(
                    f"EEG from {clock(report['signal']['start'])}, {report['signal']['seconds']:g} "
                    f"seconds, unfiltered. Each row spans \u00b1{report['signal']['scale_uv']:g} \u00b5V.", SMALL)])]
            if report.get("analysis"):
                story += [KeepTogether([Spacer(1, 2 * mm), timeline(report["analysis"]), para(
                    "Software score for each 30-second window, from 0 to 1. Red windows reached the "
                    "review threshold (dashed line), grey windows were not scored. Scores are not "
                    "probabilities of a seizure and were not used as a diagnosis.", SMALL)])]
    story += [para("Limitations", HEAD), para(report["sections"]["limitations"]),
              Spacer(1, 3 * mm), signature_block(signer)]
    build(path, story, f"EEG report {report['report_no']}",
          f"{label}. Confidential medical document. Patient {baby['patient_id']}")


SECTIONS = [("summary", "Summary of the recording"), ("observations", "Observations from the EEG"),
            ("frequency", "Frequency bands"), ("clinical_observations", "Clinical observations"),
            ("interpretation", "Doctor's interpretation"), ("recommendations", "Recommendations"),
            ("limitations", "Limitations")]


def make_prescription(path, rx, baby):
    signer = rx["signature"]
    story = letterhead("Prescription", rx["rx_no"], signer)
    story += [table(patient_rows(baby) + [["Known allergies", baby["allergies"]],
                                          ["Prescription date", when(rx["issued_at"])]], (48, 126))]
    for i, m in enumerate(rx["items"], 1):
        story.append(KeepTogether([para(f"{i}. {m['medicine']}", HEAD), table([
            ["Dose", m["dosage"]], ["Route", m["route"]], ["How often", m["frequency"]],
            ["For how long", m["duration"]], ["Instructions", m["instructions"]]], (48, 126))]))
    story += [para("Precautions", HEAD), para(rx["precautions"]), para("Follow-up", HEAD),
              para(day(rx["follow_up_date"])), signature_block(signer), Spacer(1, 3 * mm),
              para("Do not change, stop or repeat a medicine without asking the doctor. In an "
                   "emergency, contact your local emergency service.", SMALL)]
    build(path, story, f"Prescription {rx['rx_no']}",
          f"{rx['rx_no']}. Confidential medical document. Patient {baby['patient_id']}")
