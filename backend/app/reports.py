from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.graphics.shapes import Drawing, Line, Rect, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

DISCLAIMER = ("Research prototype. This report is not a diagnosis and must not be used to diagnose or "
              "treat a newborn. Final interpretation must be performed by a qualified healthcare "
              "professional.")
NAVY, RED, GREY = colors.HexColor("#293f70"), colors.HexColor("#c2415d"), colors.HexColor("#c9d0dd")


def clock(seconds):
    seconds = int(round(seconds))
    return f"{seconds // 3600}:{seconds // 60 % 60:02d}:{seconds % 60:02d}"


def _table(rows, widths, header=False):
    body = getSampleStyleSheet()["BodyText"]
    table = Table([[Paragraph(escape(str(v)), body) for v in row] for row in rows],
                  colWidths=[w * mm for w in widths], repeatRows=int(header))
    shade = (0, 0), (-1, 0) if header else (0, -1)
    table.setStyle(TableStyle([("BACKGROUND", *shade, colors.HexColor("#eef0ff")),
                               ("GRID", (0, 0), (-1, -1), .35, colors.HexColor("#dce0eb")),
                               ("VALIGN", (0, 0), (-1, -1), "TOP"),
                               ("PADDING", (0, 0), (-1, -1), 5)]))
    return table


def _timeline(result):
    width, height, base = 174 * mm, 46 * mm, 8 * mm
    plot = height - base - 4 * mm
    drawing = Drawing(width, height)
    windows = result["windows"]
    step = width / max(len(windows), 1)
    for i, w in enumerate(windows):
        if not w["usable"]:
            drawing.add(Rect(i * step, base, step, plot, fillColor=GREY, strokeColor=None))
        else:
            drawing.add(Rect(i * step, base, max(step * .9, .3), max(w["probability"] * plot, .3),
                             fillColor=RED if w["prediction"] else NAVY, strokeColor=None))
    y = base + result["threshold"] * plot
    drawing.add(Line(0, y, width, y, strokeColor=colors.black, strokeWidth=.6, strokeDashArray=[3, 2]))
    drawing.add(String(0, 1 * mm, "0:00:00", fontSize=8))
    drawing.add(String(width, 1 * mm, clock(windows[-1]["end_second"]), fontSize=8, textAnchor="end"))
    return drawing


def make_report(path, study_id, filename, sampling_rate, duration, result, reviewer):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    styles = getSampleStyleSheet()
    s, model = result["summary"], result["model"]
    head = lambda text: Paragraph(text, styles["Heading2"])
    peak = "-" if s["max_probability"] is None else f"{s['max_probability']:.3f}"
    story = [Paragraph("Neonatal EEG analysis report", styles["Title"]),
             Paragraph(DISCLAIMER, styles["BodyText"]), head("Recording"),
             _table([["Study ID", study_id], ["File", filename],
                     ["Sampling rate", f"{sampling_rate:g} Hz"], ["Duration", clock(duration)],
                     ["Requested by", reviewer]], (48, 126)),
             head("Model"),
             _table([["Version", model["version"]], ["Status", model["note"]],
                     ["Threshold", f"{result['threshold']:.3f}"],
                     ["Analysed at", f"{result['analyzed_at']} (UTC)"]], (48, 126)),
             head("Summary"),
             _table([["30-second windows scored", f"{s['windows_scored']} of {s['windows_total']}"],
                     ["Not scored, poor signal", s["windows_unusable"]],
                     ["Windows above threshold", s["windows_positive"]],
                     ["Flagged intervals", s["interval_count"]],
                     ["Flagged time", clock(s["flagged_seconds"])],
                     ["Highest score", peak],
                     ["Not analysed at the end", f"{s['unanalysed_tail_seconds']:g} s"]], (70, 104)),
             head("Seizure probability over time"), _timeline(result),
             Paragraph("Bars: model score from 0 to 1 per window. Red: at or above the threshold "
                       "(dashed). Grey: not scored. Scores are not calibrated probabilities.",
                       styles["BodyText"]),
             head("Flagged intervals")]
    if result["intervals"]:
        story.append(_table([["Start", "End", "Windows", "Highest score"]] + [
            [clock(i["start_second"]), clock(i["end_second"]), i["windows"],
             f"{i['max_probability']:.3f}"] for i in result["intervals"]], (44, 44, 40, 46), True))
    else:
        story.append(Paragraph("No window reached the threshold. This does not rule out seizures.",
                               styles["BodyText"]))
    gaps = [w for w in result["windows"] if not w["usable"]]
    if gaps:
        story += [head("Windows not scored"), _table(
            [["Start", "Reason"]] + [[clock(w["start_second"]), ", ".join(w["quality"])]
                                     for w in gaps], (44, 130), True)]
    story.append(Spacer(1, 4 * mm))
    SimpleDocTemplate(str(path), pagesize=A4, title="Neonatal EEG analysis report",
                      leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm,
                      bottomMargin=16 * mm).build(story)
