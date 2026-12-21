"""Clinical PDF documents: EEG reports and prescriptions.

The look follows Smily Saini's NeuroAI report template (white and cobalt blue,
cover with an analysis-status box, numbered sections, figures drawn with
Matplotlib, "Page N of M" headers and footers). The content is this platform's
own: measured facts from the recording, the research model's window scores when
an analysis was run, the doctor's written sections, report number and version,
and the electronic approval block.

Nothing here invents a finding. Without an analysis the report says so plainly.
"""
import io
from datetime import date
from pathlib import Path
from xml.sax.saxutils import escape
from zoneinfo import ZoneInfo

import matplotlib

matplotlib.use("Agg")  # headless: the server has no screen
from matplotlib.figure import Figure  # noqa: E402  (after choosing the backend)
from matplotlib.patches import Arc, Circle  # noqa: E402
import numpy as np  # noqa: E402
from fastapi import HTTPException  # noqa: E402
from reportlab.lib import colors  # noqa: E402
from reportlab.lib.pagesizes import A4  # noqa: E402
from reportlab.lib.styles import ParagraphStyle  # noqa: E402
from reportlab.lib.units import mm  # noqa: E402
from reportlab.pdfbase import pdfmetrics  # noqa: E402
from reportlab.pdfbase.ttfonts import TTFont  # noqa: E402
from reportlab.pdfgen import canvas as rl_canvas  # noqa: E402
from reportlab.platypus import (  # noqa: E402
    Image, KeepTogether, ListFlowable, ListItem, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle,
)

from .config import settings  # noqa: E402

# ---------------------------------------------------------------------------
# Brand (Smily's white and cobalt-blue palette)
# ---------------------------------------------------------------------------
BLUE = colors.HexColor("#4263EB")
BLUE_DARK = colors.HexColor("#2B47C8")
INK = colors.HexColor("#14284B")
MUTED = colors.HexColor("#5B6472")
RULE = colors.HexColor("#D8E2F6")
SOFT = colors.HexColor("#EDF2FF")
AMBER_BG, AMBER_LINE, AMBER_TEXT = colors.HexColor("#FFF6E5"), colors.HexColor("#D99A16"), colors.HexColor("#8A5A00")
RED_TEXT = colors.HexColor("#9B2C2C")
MPL_BLUE, MPL_RED, MPL_GREY, MPL_INK = "#4263EB", "#E0473E", "#B8C2D6", "#14284B"

# Embedded fonts (ReportLab ships them), so the PDF looks the same everywhere
# and never falls back to a font without the characters used here.
FONT, BOLD = "Vera", "VeraBd"
pdfmetrics.registerFont(TTFont(FONT, "Vera.ttf"))
pdfmetrics.registerFont(TTFont(BOLD, "VeraBd.ttf"))
pdfmetrics.registerFont(TTFont("VeraIt", "VeraIt.ttf"))

BODY = ParagraphStyle("body", fontName=FONT, fontSize=9, leading=13, textColor=INK, spaceAfter=4)
SMALL = ParagraphStyle("small", parent=BODY, fontSize=7.4, leading=10.2, textColor=MUTED, spaceAfter=2)
CAPTION = ParagraphStyle("caption", parent=SMALL, fontName="VeraIt", spaceBefore=2, spaceAfter=6)
CELL = ParagraphStyle("cell", parent=BODY, fontSize=8.4, leading=11, spaceAfter=0)
CELL_B = ParagraphStyle("cellb", parent=CELL, fontName=BOLD)
BRAND = ParagraphStyle("brand", fontName=BOLD, fontSize=11, leading=14, textColor=BLUE)
TITLE = ParagraphStyle("title", fontName=BOLD, fontSize=18, leading=23, textColor=INK, spaceAfter=2)
SUBTITLE = ParagraphStyle("subtitle", fontName=FONT, fontSize=9.8, leading=13.5, textColor=MUTED, spaceAfter=6)
HEAD = ParagraphStyle("h2", fontName=BOLD, fontSize=12, leading=16, textColor=BLUE, spaceBefore=10, spaceAfter=5)
SUB = ParagraphStyle("h3", fontName=BOLD, fontSize=9.6, leading=13, textColor=INK, spaceBefore=6, spaceAfter=3)
STATUS_HEAD = ParagraphStyle("statush", fontName=BOLD, fontSize=10.5, leading=14, spaceAfter=2)
WARN = ParagraphStyle("warn", parent=BODY, fontName=BOLD, textColor=RED_TEXT, spaceBefore=4)

WIDTH = 174 * mm
DPI = 140
SWAP = str.maketrans({"\u2264": "<=", "\u2265": ">=", "\u2192": "->", "\u2212": "-", "\u03bc": "\u00b5",
                      "\u2009": " ", "\u202f": " ", "\u00a0": " ", "\r": ""})

NO_ANALYSIS = "No software analysis was run on this recording."
NOT_A_DIAGNOSIS = ("Software scores are research review prompts. They are not confirmed seizures and not a "
                   "diagnosis. An unmarked part of the recording is not proof that it is normal.")
ELECTRODE_NOTE = ("Schematic reference only - standard 10-20 positions viewed from above, nose up. It shows "
                  "which electrodes the analysis reads. It is NOT seizure localisation and is not fitted to "
                  "this baby's head.")
# Schematic 10-20 positions (x = baby's right, y = towards the nose; head radius 1).
ELECTRODES = {"F3": (-0.30, 0.52), "F4": (0.30, 0.52), "C3": (-0.57, 0.19), "C4": (0.57, 0.19),
              "T3": (-0.95, 0.00), "T4": (0.95, 0.00), "Cz": (0.00, 0.00), "O1": (-0.40, -0.86),
              "O2": (0.40, -0.86)}
OTHER_SITES = {"Fp1": (-0.29, 0.80), "Fp2": (0.29, 0.80), "Fz": (0.00, 0.40), "F7": (-0.81, 0.50),
               "F8": (0.81, 0.50), "P3": (-0.47, -0.37), "Pz": (0.00, -0.40), "P4": (0.47, -0.37),
               "T5": (-0.78, -0.55), "T6": (0.78, -0.55)}

SECTIONS = [("summary", "Summary of the recording"), ("observations", "Observations from the EEG"),
            ("frequency", "Frequency bands"), ("clinical_observations", "Clinical observations"),
            ("interpretation", "Doctor's interpretation"), ("recommendations", "Recommendations"),
            ("limitations", "Limitations")]


# ---------------------------------------------------------------------------
# Small helpers (names kept: reports.py and care.py import some of them)
# ---------------------------------------------------------------------------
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
    """Label and value rows (or a grid with a header row), in the blue house style."""
    body = [[para(v, CELL_B if (header and r == 0) or (not header and c == 0) else CELL)
             for c, v in enumerate(row)] for r, row in enumerate(rows)]
    made = Table(body, colWidths=[w * mm for w in widths], repeatRows=int(header), hAlign="LEFT")
    shade = ((0, 0), (-1, 0)) if header else ((0, 0), (0, -1))
    made.setStyle(TableStyle([("BACKGROUND", *shade, SOFT), ("GRID", (0, 0), (-1, -1), .4, RULE),
                              ("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 5),
                              ("RIGHTPADDING", (0, 0), (-1, -1), 5), ("TOPPADDING", (0, 0), (-1, -1), 3.5),
                              ("BOTTOMPADDING", (0, 0), (-1, -1), 3.5)]))
    return made


def box(heading, text, colour, background, heading_colour):
    """The coloured status box of the cover page."""
    made = Table([[Paragraph(escape(heading), ParagraphStyle("bh", parent=STATUS_HEAD, textColor=heading_colour))],
                  [para(text)]], colWidths=[WIDTH], hAlign="LEFT")
    made.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 1, colour), ("BACKGROUND", (0, 0), (-1, -1), background),
                              ("LEFTPADDING", (0, 0), (-1, -1), 8), ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                              ("TOPPADDING", (0, 0), (-1, -1), 6), ("BOTTOMPADDING", (0, 0), (-1, -1), 6)]))
    return made


def bullets(items):
    return ListFlowable([ListItem(para(t), leftIndent=12) for t in items], bulletType="bullet",
                        start="\u2022", leftIndent=12, bulletFontName=FONT, bulletColor=BLUE)


def patient_rows(baby):
    weeks = baby.get("gestational_age_weeks")
    age = f"{weeks} weeks {baby.get('gestational_age_days') or 0} days" if weeks else None
    return [["Baby", baby["full_name"]], ["Patient ID", baby["patient_id"]],
            ["Date of birth", day(baby.get("date_of_birth"))], ["Gestational age at birth", age]]


def cover(kind, title, subtitle, number, signer):
    """Brand line, title, and the doctor's letterhead."""
    place = ", ".join(x for x in (signer.get("clinic_name"), signer.get("clinic_address")) if x)
    head = Table([[[Paragraph("NeuroAI", BRAND), Paragraph(escape(title), TITLE), para(subtitle, SUBTITLE)],
                   [para(kind, SMALL), Paragraph(escape(number), ParagraphStyle("no", parent=CELL_B, textColor=BLUE)),
                    para(signer["name"], CELL_B),
                    para(", ".join(x for x in (signer.get("qualification"), place) if x) or "Clinic not given",
                         SMALL)]]],
                 colWidths=[110 * mm, 64 * mm])
    head.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEBELOW", (0, 0), (-1, -1), 1.4, BLUE),
                              ("LEFTPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 8)]))
    return [head, Spacer(1, 4 * mm)]


def signature_block(signer):
    return KeepTogether([para("Approval", HEAD), table([
        ["Approved by", signer["name"]], ["Registration number", signer.get("registration_number")],
        ["Approved on", f"{when(signer['at'])} ({settings.timezone})"]], (48, 126)),
        para("Approved electronically: the doctor signed in, confirmed the content and typed their "
             "name. This is not a certified digital signature.", SMALL)])


class NumberedCanvas(rl_canvas.Canvas):
    """Two passes, so every page can print "Page N of M" with its header and footer."""

    def __init__(self, *args, header="", footer="", **kwargs):
        super().__init__(*args, **kwargs)
        self.header, self.footer, self.pages = header, footer, []

    def showPage(self):
        self.pages.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        total = len(self.pages)
        for state in self.pages:
            self.__dict__.update(state)
            self.decorate(total)
            super().showPage()
        super().save()

    def decorate(self, total):
        width, height = self._pagesize
        self.saveState()
        self.setStrokeColor(RULE)
        self.setLineWidth(.5)
        if self._pageNumber > 1:
            self.setFont(BOLD, 7.5)
            self.setFillColor(BLUE)
            self.drawString(18 * mm, height - 12 * mm, "NeuroAI")
            self.setFont(FONT, 7.5)
            self.setFillColor(MUTED)
            self.drawRightString(width - 18 * mm, height - 12 * mm, self.header)
            self.line(18 * mm, height - 14 * mm, width - 18 * mm, height - 14 * mm)
        self.line(18 * mm, 13 * mm, width - 18 * mm, 13 * mm)
        self.setFont(FONT, 6.8)
        self.setFillColor(MUTED)
        self.drawString(18 * mm, 9 * mm, self.footer)
        self.drawRightString(width - 18 * mm, 9 * mm, f"Page {self._pageNumber} of {total}")
        self.restoreState()


def build(path, story, title, header, footer):
    Path(path).parent.mkdir(parents=True, exist_ok=True)

    def make(*args, **kwargs):
        return NumberedCanvas(*args, header=header, footer=footer, **kwargs)
    SimpleDocTemplate(str(path), pagesize=A4, title=title, author="NeuroAI", leftMargin=18 * mm,
                      rightMargin=18 * mm, topMargin=19 * mm, bottomMargin=18 * mm).build(story, canvasmaker=make)


# ---------------------------------------------------------------------------
# Figures (Matplotlib, object-oriented API: safe with several requests at once)
# ---------------------------------------------------------------------------
def picture(figure, width=WIDTH):
    buffer = io.BytesIO()
    figure.savefig(buffer, format="png", dpi=DPI, facecolor="white")
    w, h = figure.get_size_inches()
    buffer.seek(0)
    return Image(buffer, width=width, height=width * h / w)


def tidy(ax):
    ax.tick_params(labelsize=7, colors=MPL_INK)
    ax.grid(True, alpha=.25, linewidth=.4)
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)


def eeg_figure(signal):
    """Every channel's min/max envelope over the stored stretch, on one shared scale."""
    rows = signal["channels"]
    figure = Figure(figsize=(9.6, .62 * len(rows) + .9))
    ax = figure.add_subplot(111)
    span = signal["scale_uv"]
    for i, c in enumerate(rows):
        y = np.clip(np.asarray(c["points"], dtype=float) / span, -1.6, 1.6) * .45 - i
        x = signal["start"] + np.linspace(0, signal["seconds"], len(y))
        ax.plot(x, y, color=MPL_BLUE, linewidth=.55)
    ax.set_yticks([-i for i in range(len(rows))], [c["name"] for c in rows])
    ax.set_xlim(signal["start"], signal["start"] + signal["seconds"])
    ax.set_xlabel("Time in the recording (s)", fontsize=7.5)
    bar_x = signal["start"] + signal["seconds"] * .985
    ax.plot([bar_x, bar_x], [-len(rows) + .55, -len(rows) + 1], color=MPL_INK, linewidth=1.2)
    ax.text(bar_x - signal["seconds"] * .01, -len(rows) + .78, f"{signal['scale_uv']:g} \u00b5V", fontsize=6.5,
            ha="right", va="center")
    tidy(ax)
    ax.grid(False)
    figure.subplots_adjust(left=.07, right=.99, top=.98, bottom=.1)
    return picture(figure)


def spectrum_figure(spectrum):
    """Power spectrum of each channel (thin) and their median (thick), log scale."""
    figure = Figure(figsize=(9.2, 3.4))
    ax = figure.add_subplot(111)
    f = np.asarray(spectrum["frequency_hz"])
    for name, values in spectrum["channels"].items():
        ax.plot(f, values, linewidth=.6, alpha=.45, label=name)
    ax.plot(f, spectrum["median"], color=MPL_INK, linewidth=1.6, label="Median")
    for edge in (4, 8, 13):
        ax.axvline(edge, color=MPL_GREY, linewidth=.8, linestyle="--")
    for low, high, name in ((0.5, 4, "Delta"), (4, 8, "Theta"), (8, 13, "Alpha"), (13, 30, "Beta")):
        ax.text((low + high) / 2, 1.02, name, transform=ax.get_xaxis_transform(), ha="center", fontsize=7,
                color=MPL_BLUE)
    ax.set_yscale("log")
    ax.set_xlim(.5, 30)
    ax.set_xlabel("Frequency (Hz)", fontsize=7.5)
    ax.set_ylabel("Power density (\u00b5V\u00b2/Hz)", fontsize=7.5)
    ax.legend(fontsize=6.2, ncol=5, loc="upper right", framealpha=.9)
    tidy(ax)
    figure.subplots_adjust(left=.09, right=.99, top=.9, bottom=.15)
    return picture(figure)


def band_figure(rows):
    figure = Figure(figsize=(9.2, .38 * len(rows) + .5))
    ax = figure.add_subplot(111)
    names = [f"{r['band']} ({r['range']})" for r in rows][::-1]
    shares = [100 * r["share"] for r in rows][::-1]
    ax.barh(names, shares, color=MPL_BLUE, height=.55)
    for i, v in enumerate(shares):
        ax.text(v + 1, i, f"{v:.0f}%", va="center", fontsize=7)
    ax.set_xlim(0, 105)
    ax.set_xlabel("Share of the 0.5-30 Hz power (%)", fontsize=7.5)
    tidy(ax)
    figure.subplots_adjust(left=.2, right=.99, top=.95, bottom=.25)
    return picture(figure)


def score_figure(analysis, windows):
    """Score of every 30-second window against the review threshold."""
    figure = Figure(figsize=(9.6, 2.5))
    ax = figure.add_subplot(111)
    for w in windows:
        colour = (MPL_RED if w["prediction"] else MPL_BLUE) if w["usable"] else MPL_GREY
        height = w["probability"] if w["usable"] else 1
        ax.bar(w["start"], height, width=(w["end"] - w["start"]) * .92, align="edge", color=colour,
               alpha=1 if w["usable"] else .45)
    ax.axhline(analysis["threshold"], color=MPL_INK, linestyle="--", linewidth=1)
    ax.text(windows[-1]["end"], analysis["threshold"] + .03, f"review threshold {analysis['threshold']:.2f}",
            ha="right", fontsize=6.8)
    ax.set_ylim(0, 1.05)
    ax.set_xlim(0, windows[-1]["end"])
    ax.set_xlabel("Time in the recording (s)", fontsize=7.5)
    ax.set_ylabel("Software score", fontsize=7.5)
    tidy(ax)
    figure.subplots_adjust(left=.07, right=.99, top=.95, bottom=.2)
    return picture(figure)


def electrode_figure():
    figure = Figure(figsize=(4.4, 4.4))
    ax = figure.add_subplot(111)
    ax.set_xlim(-1.35, 1.35)
    ax.set_ylim(-1.3, 1.35)
    ax.set_aspect("equal")
    ax.axis("off")
    ax.add_patch(Circle((0, 0), 1, fill=False, color=MPL_INK, linewidth=1.3))
    ax.plot([-.13, 0, .13], [.99, 1.15, .99], color=MPL_INK, linewidth=1.3)
    ax.add_patch(Arc((-1.0, -.05), .22, .44, theta1=110, theta2=250, color=MPL_INK, linewidth=1.1))
    ax.add_patch(Arc((1.0, -.05), .22, .44, theta1=-70, theta2=70, color=MPL_INK, linewidth=1.1))
    for sites, used in ((OTHER_SITES, False), (ELECTRODES, True)):
        for name, (x, y) in sites.items():
            ax.plot(x, y, "o", markersize=7 if used else 3.5, color=MPL_BLUE if used else "#D3D8E2",
                    markeredgecolor=MPL_BLUE if used else "#AEB6C4")
            dx, dy = (.17, -.1) if (x, y) == (0, 0) else (.16 * x / np.hypot(x, y), .16 * y / np.hypot(x, y))
            ax.text(x + dx, y + dy, name, fontsize=7.5 if used else 6, ha="center", va="center",
                    fontweight="bold" if used else "normal", color=MPL_BLUE if used else "#8A93A3")
    ax.text(0, -1.25, "Left            (viewed from above)            Right", fontsize=6.5, ha="center",
            color="#8A93A3")
    figure.subplots_adjust(left=0, right=1, top=1, bottom=0)
    return picture(figure, 78 * mm)


# ---------------------------------------------------------------------------
# The software analysis, as stored with the report
# ---------------------------------------------------------------------------
def windows_of(analysis):
    rows, start = [], 0.0
    for w in analysis["windows"]:
        end = float(w["end_second"])
        begin = float(w.get("start_second", max(start, end - 30)))
        rows.append({**w, "start": begin, "end": end})
        start = end
    return rows


def intervals_of(windows):
    """Neighbouring windows at or above the threshold, joined, as the website shows them."""
    found, current = [], None
    for w in windows:
        if w["usable"] and w["prediction"]:
            if current and abs(current["end"] - w["start"]) < 1e-6:
                current["end"], current["windows"] = w["end"], current["windows"] + 1
                current["max"] = max(current["max"], w["probability"])
            else:
                current = {"start": w["start"], "end": w["end"], "windows": 1, "max": w["probability"]}
                found.append(current)
        else:
            current = None
    return found


def model_name(report):
    return dict(map(tuple, report["facts"]["recording"])).get("Software analysis") or "Not run"


# ---------------------------------------------------------------------------
# EEG report
# ---------------------------------------------------------------------------
def make_eeg_report(path, report, baby):
    facts, signer, sections = report["facts"], report["signature"], report["sections"]
    analysis, signal, spectrum = report.get("analysis"), report.get("signal"), report.get("spectrum")
    charts = report.get("include_charts", True)
    label = f"{report['report_no']}, version {report['version']}"
    windows = windows_of(analysis) if analysis and analysis.get("windows") else []
    flagged = intervals_of(windows)
    scored = [w for w in windows if w["usable"]]

    story = cover("EEG report", "Neonatal EEG Recording Report",
                  "Recording facts, research-software review prompts and the doctor's findings", label, signer)
    if windows:
        story.append(box(
            "SOFTWARE ANALYSIS RUN - FOR REVIEW, NOT DIAGNOSIS",
            f"Model {model_name(report)} scored {len(scored)} of {len(windows)} windows of 30 seconds. "
            f"{sum(w['prediction'] for w in scored)} reached the review threshold, in {len(flagged)} separate "
            f"interval{'s' if len(flagged) != 1 else ''}. {len(windows) - len(scored)} could not be scored. "
            + NOT_A_DIAGNOSIS, BLUE, SOFT, BLUE_DARK))
    else:
        story.append(box("NO SOFTWARE ANALYSIS", NO_ANALYSIS + " This report contains no window scores and "
                         "no review intervals. That does not mean the recording is normal.",
                         AMBER_LINE, AMBER_BG, AMBER_TEXT))
    story += [Spacer(1, 4 * mm),
              KeepTogether([para("Patient summary", HEAD), table(patient_rows(baby), (52, 122)),
                            para("Entered by the family or the doctor; not checked against hospital records.",
                                 SMALL)]),
              KeepTogether([para("Recording summary", HEAD), table(facts["recording"], (52, 122))]),
              para(dict(SECTIONS)["summary"], HEAD), para(sections.get("summary"))]

    # 1. Signal
    if charts and signal:
        story += [KeepTogether([para("1. EEG signal", HEAD), eeg_figure(signal), para(
            f"Figure 1 - EEG from {clock(signal['start'])} to {clock(signal['start'] + signal['seconds'])} "
            f"({signal['seconds']:g} seconds), all nine channels, as recorded (no filter). Each row shows the "
            f"lowest and highest value of each short step, so brief spikes stay visible. Scale bar: "
            f"{signal['scale_uv']:g} \u00b5V.", CAPTION)])]
    else:
        story += [para("1. EEG signal", HEAD), para("The EEG picture was left out of this PDF by the doctor."
                                                    if signal else "No EEG picture was stored with this report.",
                                                    SMALL)]

    # 2. Frequency analysis
    story += [para("2. Frequency analysis", HEAD), para(sections.get("frequency"))]
    if facts.get("bands"):
        story += [KeepTogether([table([["Band", "Range", "Power (\u00b5V\u00b2)", "Amplitude, RMS (\u00b5V)", "Share"]] + [
            [r["band"], r["range"], f"{r['power_uv2']:.1f}", f"{r['rms_uv']:.1f}", f"{r['share']:.0%}"]
            for r in facts["bands"]], (28, 32, 38, 46, 30), True), para(facts.get("bands_note"), SMALL)])]
        if charts:
            story += [KeepTogether([band_figure(facts["bands"]), para(
                "Figure 2 - share of each band in the measured power (median over the usable channels).",
                CAPTION)])]
    if charts and spectrum:
        story += [KeepTogether([spectrum_figure(spectrum), para(
            "Figure 3 - power spectrum of the same 30 seconds: one thin line per channel and the median in "
            f"black. Method: {spectrum.get('method', 'Welch')}. A peak only describes the signal; it is never "
            "a detection of seizure activity.", CAPTION)])]

    # 3. Review windows from the research software
    story.append(para("3. Review windows from the research software", HEAD))
    if windows:
        story += [para(sections.get("observations")), table([
            ["Model", model_name(report)], ["Windows scored", f"{len(scored)} of {len(windows)} (30 s each)"],
            ["Not scored (poor signal)", str(len(windows) - len(scored))],
            ["At or above the threshold", str(sum(w["prediction"] for w in scored))],
            ["Review threshold", f"{analysis['threshold']:.2f}"],
            ["Separate review intervals", str(len(flagged))]], (60, 114))]
        if charts:
            story += [KeepTogether([score_figure(analysis, windows), para(
                "Figure 4 - software score of every 30-second window, from 0 to 1. Red: at or above the "
                "review threshold (dashed line). Blue: below it. Grey: not scored. Scores are not "
                "probabilities of a seizure.", CAPTION)])]
        if flagged:
            story += [para("Intervals to review", SUB), table([["From", "To", "Windows", "Highest score"]] + [
                [clock(i["start"]), clock(i["end"]), str(i["windows"]), f"{i['max']:.2f}"] for i in flagged],
                (40, 40, 40, 54), True)]
        else:
            story.append(para("No window reached the review threshold.", BODY))
        story.append(para(NOT_A_DIAGNOSIS, WARN))
    else:
        story += [para(NO_ANALYSIS, CELL_B), para(
            "There are therefore no scores, review intervals or event table in this report. An empty section "
            "means nothing was analysed - not that no seizures were present.", BODY)]
        if sections.get("observations") and sections["observations"].strip() != NO_ANALYSIS:
            story.append(para(sections["observations"]))

    # 4. The doctor's findings
    story.append(para("4. Doctor's findings", HEAD))
    for key in ("clinical_observations", "interpretation", "recommendations"):
        story += [KeepTogether([para(dict(SECTIONS)[key], SUB), para(sections.get(key))])]

    # 5. Electrode positions
    story += [KeepTogether([para("5. Electrode positions", HEAD), Table(
        [[electrode_figure(), para(ELECTRODE_NOTE + " Filled blue: F3, F4, C3, C4, O1, O2, T3, T4 and Cz, the "
                                   "nine channels this platform reads. Grey: other standard sites, for "
                                   "orientation only.", BODY)]],
        colWidths=[82 * mm, 92 * mm], style=[("VALIGN", (0, 0), (-1, -1), "MIDDLE")])])]

    # 6. Plain language
    story += [KeepTogether([para("6. In plain words, for the family", HEAD), para(
        "An EEG records the brain's tiny electrical signals through small sensors on the scalp. It only "
        "records; it does not send anything into the baby. In Figure 1 each line is one sensor, time runs "
        "from left to right, and taller swings mean stronger signals at that moment.")]), para(
        "The frequency figures sort the signal by how fast it rises and falls. Newborn EEG is mostly slow "
        "waves (delta and theta). These figures describe the signal; they do not find illness.")]
    if windows:
        story.append(para(
            "Research software gave every 30-second part a score. Parts with a high score are only marked for "
            "the doctor to look at carefully. The software can miss seizures and can mark normal parts, so "
            "the doctor's own reading in section 4 is what counts."))
    else:
        story.append(para("No research software was run on this recording, so the doctor's reading in "
                          "section 4 is the only review in this report."))
    story.append(para("If your baby has a seizure, struggles to breathe, turns blue or cannot be woken, call "
                      "your local emergency number (112 in India) or go to the nearest hospital now.", WARN))

    # 7. Technical details and limitations
    technical = [["Channels read", "F3, F4, C3, C4, O1, O2, T3, T4, Cz"],
                 ["Signal shown", "As recorded; min/max envelope for display; no filter in Figure 1"],
                 ["Frequency method", facts.get("bands_note") or "Not measured"],
                 ["Software analysis", f"{model_name(report)}; 30-second windows, filtered 0.5-30 Hz and "
                                       f"resampled to 256 Hz before scoring" if windows else NO_ANALYSIS],
                 ["Not stored", "Electrode impedance, device filter settings and video are not kept by this "
                                "platform and are never estimated"]]
    story += [KeepTogether([para("7. Technical details and limitations", HEAD), table(technical, (46, 128))]),
              para("Limitations", SUB), para(sections.get("limitations")), bullets([
                  "On babies it had not seen, the model found about half of seizure windows and raised about "
                  "three false alarms per hour of recording." if windows else
                  "Without software analysis, this report relies only on the doctor's review.",
                  "Review intervals are no finer than 30 seconds.",
                  "The electrode figure is a schematic, not localisation.",
                  "This is a research prototype, not a certified medical device."]),
              Spacer(1, 3 * mm), signature_block(signer)]
    build(path, story, f"EEG report {report['report_no']}", f"EEG report {label}",
          f"Confidential medical document. Patient {baby['patient_id']}. Research prototype, not a diagnosis.")


# ---------------------------------------------------------------------------
# Prescription
# ---------------------------------------------------------------------------
def make_prescription(path, rx, baby):
    signer = rx["signature"]
    story = cover("Prescription", "Prescription", "Medicines prescribed by the doctor named on the right",
                  rx["rx_no"], signer)
    story += [table(patient_rows(baby) + [["Known allergies", baby.get("allergies")],
                                          ["Prescription date", when(rx["issued_at"])]], (52, 122))]
    for i, m in enumerate(rx["items"], 1):
        story.append(KeepTogether([para(f"{i}. {m['medicine']}", HEAD), table([
            ["Dose", m["dosage"]], ["Route", m["route"]], ["How often", m["frequency"]],
            ["For how long", m["duration"]], ["Instructions", m["instructions"]]], (52, 122))]))
    story += [para("Precautions", HEAD), para(rx["precautions"]), para("Follow-up", HEAD),
              para(day(rx["follow_up_date"])), signature_block(signer), Spacer(1, 3 * mm),
              para("Do not change, stop or repeat a medicine without asking the doctor. In an emergency, "
                   "contact your local emergency service.", WARN)]
    build(path, story, f"Prescription {rx['rx_no']}", f"Prescription {rx['rx_no']}",
          f"Confidential medical document. Patient {baby['patient_id']}.")
