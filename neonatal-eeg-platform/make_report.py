"""Prove that both datasets trained the models, and write the project report.

Every number is read from the saved results in this folder. Nothing is
retrained and no threshold is changed.
"""
import json
import subprocess
import sys
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.metrics import precision_recall_curve, roc_auc_score, roc_curve

import show_accuracy as sa

HERE = Path(__file__).resolve().parent
OUT = Path("results/combined_model_comparison")
COLOURS = {"resnet18": ("#1f5fa8", "-"), "cnn": ("#c2415d", "--"), "cnn_bilstm": ("#4d7f39", ":")}


def stop(message):
    raise SystemExit(f"\nSTOPPED: {message}")


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def verified_final(root):
    """The chosen model, only after the both-datasets check passes again."""
    selected = root / "results/combined/SELECTED.txt"
    record = None
    if selected.is_file():
        name = selected.read_text(encoding="utf-8").strip()
        record = root / "results/combined" / name / "final/training_record.json"
    if record is None or not record.is_file():
        stop("the final model is not finished yet.\nChoose 4 in the START menu, wait for "
             "FINISHED, then choose 3 again.")
    check = subprocess.run([sys.executable, "-m", "scripts.verify_final_model",
                            f"results/combined/{name}/final"], cwd=root, capture_output=True,
                           text=True, encoding="utf-8", errors="replace")
    if check.returncode or "RESULT: PASSED" not in check.stdout:
        stop("the both-datasets check did not pass.\n" + check.stdout + check.stderr[-1500:])
    return name, read_json(record)


def contribution(record):
    """What each dataset gave to the final model, from the training log."""
    c, bags = record["ledger"]["components"], record["ledger"]["positive_bags"]
    n, s = c["nathan_windows"], c["sumit_negative_windows"]
    return [["", "Nathan", "Sumit"],
            ["Babies giving labelled windows", f"{n['subjects']}", f"{s['subjects']}"],
            ["Recordings giving labelled windows", f"{n['recordings']}", f"{s['recordings']}"],
            ["Labelled 30-second windows used", f"{n['unique_windows']:,}",
             f"{s['unique_windows']:,}"],
            ["Training steps that used it", f"{n['optimiser_steps']:,}",
             f"{s['optimiser_steps']:,}"],
            ["Seizure recordings used through MIL", "Not needed", f"{len(bags)}"],
            ["MIL updates from those recordings", "Not needed",
             f"{sum(b['updates'] for b in bags.values()):,}"]]


def sumit_rows(run):
    """Held-out Sumit windows from the five folds, with each fold's own threshold."""
    rows = pd.concat([pd.read_csv(run / f"fold{i}/test_predictions.csv") for i in range(5)],
                     ignore_index=True)
    rows = rows[rows["dataset"] == "sumit"].copy()
    rows["flagged"] = rows["probability"] >= rows["threshold"]
    return rows


def lead_interval(rows, best, other, draws=400):
    """95% interval of the ROC-AUC difference, resampling whole babies."""
    rng = np.random.default_rng(0)
    y = rows[best]["label"].to_numpy()
    a, b = (rows[m]["probability"].to_numpy() for m in (best, other))
    babies = [np.asarray(i) for i in rows[best].groupby("subject_id").indices.values()]
    values = []
    for _ in range(draws):
        pick = np.concatenate([babies[i] for i in rng.integers(len(babies), size=len(babies))])
        if 0 < y[pick].sum() < len(pick):
            values.append(roc_auc_score(y[pick], a[pick]) - roc_auc_score(y[pick], b[pick]))
    return np.percentile(values, [2.5, 97.5])


def draw_curves(rows, table, path):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    plt.rcParams.update({"font.size": 9, "axes.spines.top": False, "axes.spines.right": False})
    fig, (left, right) = plt.subplots(1, 2, figsize=(6.5, 3.5), layout="constrained")
    for model, frame in rows.items():
        colour, dash = COLOURS[model]
        row = table.loc[sa.MODELS[model]]
        fpr, tpr, _ = roc_curve(frame["label"], frame["probability"])
        precision, recall, _ = precision_recall_curve(frame["label"], frame["probability"])
        left.plot(fpr, tpr, dash, color=colour, lw=1.8,
                  label=f"{sa.MODELS[model]} ({row['ROC-AUC']:.3f})")
        right.plot(recall, precision, dash, color=colour, lw=1.8,
                   label=f"{sa.MODELS[model]} ({row['PR-AUC']:.3f})")
    share = next(iter(rows.values()))["label"].mean()
    left.plot([0, 1], [0, 1], color="#6b6b6b", lw=1, label="Guessing (0.500)")
    right.axhline(share, color="#6b6b6b", lw=1, label=f"Guessing ({share:.3f})")
    left.set(xlabel="False-positive rate", ylabel="Sensitivity", title="ROC curve (area)")
    right.set(xlabel="Sensitivity", ylabel="Precision", title="Precision-recall curve (area)")
    for ax in (left, right):
        ax.set(xlim=(-0.02, 1.02), ylim=(-0.02, 1.04), aspect="equal")
        ax.legend(frameon=False, fontsize=8, loc="upper center", bbox_to_anchor=(0.5, -0.2))
    fig.savefig(path, dpi=200)
    plt.close(fig)


def write_word(path, facts):
    from docx import Document
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Cm, Pt, RGBColor
    f = facts
    doc = Document()
    page = doc.sections[0]
    page.page_width, page.page_height = Cm(21), Cm(29.7)
    page.left_margin = page.right_margin = page.top_margin = page.bottom_margin = Cm(2.3)
    for name, size, before in (("Normal", 11, 0), ("Title", 22, 0), ("Heading 1", 15, 14),
                               ("Heading 2", 12, 10)):
        style = doc.styles[name]
        style.font.name, style.font.size = "Calibri", Pt(size)
        style.element.get_or_add_rPr().get_or_add_rFonts().set(qn("w:eastAsia"), "Calibri")
        for theme in ("asciiTheme", "hAnsiTheme", "eastAsiaTheme", "cstheme"):
            style.element.rPr.rFonts.attrib.pop(qn(f"w:{theme}"), None)
        style.paragraph_format.space_before = Pt(before)
        style.paragraph_format.space_after = Pt(6)
        if name != "Normal":
            style.font.color.rgb = RGBColor(0x1E, 0x31, 0x5A)

    def text(*paragraphs):
        for value in paragraphs:
            doc.add_paragraph(value)

    def bullets(*items):
        for value in items:
            doc.add_paragraph(value, style="List Bullet")

    def caption(value):
        p = doc.add_paragraph()
        run = p.add_run(value)
        run.italic, run.font.size = True, Pt(10)
        return p

    def table(title, data, widths):
        caption(title).paragraph_format.keep_with_next = True
        t = doc.add_table(len(data), len(data[0]), style="Table Grid")
        t.autofit = False
        for column, width in zip(t.columns, widths):
            column.width = Cm(width)
        for i, row in enumerate(data):
            no_split = OxmlElement("w:cantSplit")
            t.rows[i]._tr.get_or_add_trPr().append(no_split)
            for j, value in enumerate(row):
                cell = t.cell(i, j)
                cell.width = Cm(widths[j])
                p = cell.paragraphs[0]
                p.paragraph_format.space_after = Pt(2)
                p.paragraph_format.keep_with_next = i < len(data) - 1
                run = p.add_run(str(value))
                run.font.size, run.bold = Pt(10), i == 0
                if j:
                    p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
                if i == 0:
                    shade = OxmlElement("w:shd")
                    for key, v in (("val", "clear"), ("color", "auto"), ("fill", "E4EAF5")):
                        shade.set(qn(f"w:{key}"), v)
                    cell._tc.get_or_add_tcPr().append(shade)
        doc.add_paragraph().paragraph_format.space_after = Pt(2)

    e, best, row = f["expected"], f["best"], f["best_row"]
    bags = len(e["positive_bags"])
    doc.add_paragraph("Neonatal EEG Seizure Detection Using Two Datasets", style="Title")
    text(f"Project report, {date.today():%d %B %Y}",
         "Research prototype. Not for diagnosis or treatment decisions.")

    doc.add_heading("Abstract", 1)
    text(f"This project detects possible seizures in newborn EEG. Three deep-learning models "
         f"({', '.join(sa.MODELS.values())}) were trained on two datasets together: Nathan "
         f"({e['nathan_subjects']} babies) and Sumit ({f['sumit_babies']} babies). Each model was "
         f"tested on babies it had not seen, using five-fold cross-validation. The selected "
         f"model, {best}, reached an accuracy of {row['Accuracy (%)']:.2f}%, a sensitivity of "
         f"{row['Sensitivity/Recall (%)']:.2f}%, a specificity of {row['Specificity (%)']:.2f}% "
         f"and a ROC-AUC of {row['ROC-AUC']:.3f} on the Nathan recordings. A web application "
         f"lets a user upload a recording, view the result and download a report.")

    doc.add_heading("1. Introduction", 1)
    text("Seizures in newborn babies often have few visible signs, so they are identified from "
         "the electroencephalogram (EEG). Reading long recordings takes time and expertise. "
         "This project studies whether a model can point a reviewer to the parts of a "
         "recording that are worth checking first.")
    bullets("Train seizure-detection models on both datasets without treating unknown labels as "
            "known.", "Compare three models fairly on the same unseen babies.",
            "Provide a working application for uploading and reviewing EEG recordings.")

    doc.add_heading("2. Datasets", 1)
    text("The datasets have different kinds of labels. Nathan marks when each seizure occurs. "
         "Sumit only states whether a whole recording contains a seizure.")
    table("Table 1. The two datasets.", [
        ["", "Nathan [1]", "Sumit [2]"], ["Babies", e["nathan_subjects"], f["sumit_babies"]],
        ["30-second windows", f"{e['nathan_windows']:,}", f"{f['sumit_windows']:,}"],
        ["Seizure windows", f"{f['nathan_seizure']:,}", "Times unknown"],
        ["Non-seizure windows", f"{e['nathan_windows'] - f['nathan_seizure']:,}",
         f"{e['sumit_negative_windows']:,}"],
        ["Windows with unknown label", "0", f"{f['unknown']:,}"],
        ["Recordings known to contain a seizure", "Marked by time", bags]], (7.4, 4.5, 4.5))

    doc.add_heading("3. Method", 1)
    doc.add_heading("3.1 Preparing the EEG", 2)
    bullets("Nine electrodes were used: F3, F4, C3, C4, O1, O2, T3, T4 and Cz.",
            "Recordings were split into 30-second windows, filtered to 0.5-30 Hz and resampled "
            "to 256 Hz.", f["reference"],
            "Each window became a spectrogram, and only its 1-30 Hz rows were given to the model.")
    doc.add_heading("3.2 The three models", 2)
    bullets("ResNet-18: a residual network [4] that started from weights learned on ImageNet "
            "photographs and was adapted to nine EEG channels.",
            "CNN: a small network with three convolution layers (32, 64 and 128 filters), "
            "trained from the start.",
            "CNN-BiLSTM: two convolution layers (32 and 64 filters) followed by a bidirectional "
            "LSTM that reads the window in time order.")
    doc.add_heading("3.3 Training on both datasets", 2)
    text("Training combined three parts:")
    bullets("Nathan windows, labelled as seizure or non-seizure.",
            "Sumit windows from recordings without seizures, labelled as non-seizure.",
            f"The {bags} Sumit recordings that contain a seizure, at regular intervals, learned "
            "as whole recordings with Multiple Instance Learning (MIL) [3]. Their windows were "
            "never labelled as seizure or non-seizure.")
    text("Class weights were calculated from Nathan only, so that the many Sumit non-seizure "
         "windows did not distort them.")
    doc.add_heading("3.4 Testing", 2)
    text("The babies in both datasets were divided into five groups. Each group was the test "
         "set once, another was used for validation, and the rest were used for training. No "
         "baby was in more than one of these sets at the same time. The decision threshold was "
         "chosen on validation babies and never on test babies.",
         f"All models used the same groups, settings and random seed ({f['seed']}). The model "
         "used in the application was chosen by its mean PR-AUC per baby, then trained again on "
         "all data from both datasets.")

    doc.add_heading("4. Results", 1)
    doc.add_heading("4.1 Proof that both datasets were used", 2)
    text(f"The program recorded what was used while the final {best} model was being trained. "
         "An automatic check of this record passed.")
    table("Table 2. What each dataset contributed to the final model.", f["contribution"],
          (8.4, 4, 4))
    doc.add_heading("4.2 Results on Nathan", 2)
    text(f"Table 3 shows {f['test_babies']} unseen babies and {f['test_windows']:,} windows.")
    shown = [["", *sa.MODELS.values()]]
    for key in f["table"].columns:
        digits = 3 if key in ("ROC-AUC", "PR-AUC") else 2
        shown.append([key, *(f"{int(v):,}" if key in ("TP", "TN", "FP", "FN") else
                             "-" if pd.isna(v) else f"{v:.{digits}f}" for v in f["table"][key])])
    table("Table 3. Held-out Nathan test results.", shown, (6.1, 3.4, 3.4, 3.5))
    doc.add_picture(str(f["figure"]), width=Cm(16))
    doc.paragraphs[-1].paragraph_format.keep_with_next = True
    caption("Figure 1. ROC and precision-recall curves on the held-out Nathan windows.")
    doc.add_heading("4.3 Results on Sumit", 2)
    text("Sumit does not give seizure times, so only false detections can be counted. Table 4 "
         "uses held-out recordings without seizures.")
    table("Table 4. Held-out Sumit recordings without seizures.", f["sumit_table"],
          (4.9, 3.8, 3.9, 3.8))
    text(f"In the {bags} recordings that contain a seizure, the models flagged these numbers of "
         "windows. They cannot be called right or wrong, because the seizure times are unknown.")
    table("Table 5. Windows flagged in held-out Sumit recordings with seizures.", f["bag_table"],
          (5.5, 3.6, 3.6, 3.7))

    doc.add_heading("5. Discussion", 1)
    gain = row["Accuracy (%)"] - f["always_no"]
    text(f"Always answering \"no seizure\" would give {f['always_no']:.2f}% accuracy on Nathan, "
         f"because most windows have no seizure. {best} is {abs(gain):.2f} percentage points "
         f"{'above' if gain >= 0 else 'below'} this. Accuracy alone therefore says little, and "
         "sensitivity, precision and ROC-AUC matter more.",
         f"{best} found {row['Sensitivity/Recall (%)']:.1f}% of the seizure windows and missed "
         f"{100 - row['Sensitivity/Recall (%)']:.1f}%. It raised "
         f"{row['False alarms per hour']:.2f} false alarms per hour.", *f["leads"])
    doc.add_heading("Limitations", 2)
    bullets("Seizure detection could only be measured on Nathan, because Sumit has no seizure "
            "times.", f"Sumit has only {bags} recordings with seizures, from "
            f"{f['bag_babies']} babies.",
            "The models were compared and the best one selected on the same babies, so its score "
            "may be slightly optimistic.",
            "Training used one random seed. Other seeds could change the results.",
            "The models were not tested on recordings from any other hospital.",
            "The number of missed seizure windows is too high for clinical use.")

    doc.add_heading("6. Application", 1)
    text("The application uses React for the website, FastAPI for the server, PyTorch for the "
         "model and SQLite for storage. A user can upload an EDF recording, run the analysis, "
         "view the signal and spectrogram, see which intervals were flagged, and download a CSV "
         "or PDF report. It uses the same preprocessing code that was checked against the "
         "training data.")

    doc.add_heading("7. Conclusion", 1)
    text(f"Three models were trained on both datasets and compared on the same unseen babies. "
         f"{best} was selected, with a ROC-AUC of {row['ROC-AUC']:.3f}. It ranks seizure "
         "windows clearly better than chance but still misses many of them. Future work should "
         "test more random seeds, use longer context around each window, and evaluate the model "
         "on recordings from another hospital.")

    doc.add_heading("References", 1)
    text("[1] Stevenson NJ, Tapani K, Lauronen L, Vanhatalo S. A dataset of neonatal EEG "
         "recordings with seizure annotations. Scientific Data 6, 190039 (2019). "
         "https://doi.org/10.1038/sdata.2019.39",
         "[2] O'Toole JM, Mathieson SR, Raurale SA, et al. Neonatal EEG graded for severity of "
         "background abnormalities in hypoxic-ischaemic encephalopathy. Scientific Data 10, 129 "
         "(2023). https://doi.org/10.1038/s41597-023-02002-8",
         "[3] Dietterich TG, Lathrop RH, Lozano-P\u00e9rez T. Solving the multiple instance "
         "problem with axis-parallel rectangles. Artificial Intelligence 89, 31-71 (1997).",
         "[4] He K, Zhang X, Ren S, Sun J. Deep residual learning for image recognition. IEEE "
         "CVPR, 770-778 (2016).")
    doc.save(path)


def main(root=HERE):
    name, record = verified_final(root)
    table = sa.main(root).set_index("Model")
    runs = sa.find_runs(root)
    rows = {m: sa.load(p)[0] for m, p in runs.items()}
    sumit = {m: sumit_rows(p) for m, p in runs.items()}
    config, expected = record["cross_validation"], record["expected"]
    model = config["model"]
    if runs.get(model, Path()).name != name:
        stop("the final model does not belong to these three test results.")
    given = contribution(record)
    print("\nPROOF THAT BOTH DATASETS TRAINED THE FINAL MODEL "
          f"({sa.MODELS[model]}): CHECK PASSED\n")
    print(pd.DataFrame(given[1:], columns=given[0]).set_index("").to_string())

    clean = {m: s[~s["recording_positive"]] for m, s in sumit.items()}
    sumit_table = [["", "Windows tested", "Wrongly flagged", "Specificity (%)"]] + [
        [sa.MODELS[m], f"{len(s):,}", f"{int(s['flagged'].sum()):,}",
         f"{100 * (1 - s['flagged'].mean()):.2f}"] for m, s in clean.items()]
    print("\nHELD-OUT SUMIT RECORDINGS WITHOUT SEIZURES\n")
    print(pd.DataFrame(sumit_table[1:], columns=sumit_table[0]).set_index("").to_string())
    first = sumit[model]
    positive = first[first["recording_positive"]]
    bag_table = [["Recording", *sa.MODELS.values()]]
    for recording in sorted(positive["recording"].unique()):
        bag_table.append([recording] + [
            f"{int(s.loc[s['recording'] == recording, 'flagged'].sum())} of "
            f"{int((s['recording'] == recording).sum())}" for s in sumit.values()])

    out = root / OUT
    figure = out / "roc_and_precision_recall.png"
    draw_curves(rows, table, figure)
    pd.DataFrame(sumit_table[1:], columns=["Model", *sumit_table[0][1:]]).to_csv(
        out / "sumit_heldout_results.csv", index=False)
    pd.DataFrame(given[1:], columns=["Measure", *given[0][1:]]).to_csv(
        out / "both_datasets_proof.csv", index=False)
    leads = []
    for other in sa.MODELS:
        if other == model:
            continue
        low, high = lead_interval(rows, model, other)
        gap = table.loc[sa.MODELS[model], "ROC-AUC"] - table.loc[sa.MODELS[other], "ROC-AUC"]
        meaning = ("This interval includes zero, so the difference could be due to chance."
                   if low <= 0 <= high else "This interval does not include zero, so chance alone "
                   "is an unlikely explanation.")
        leads.append(f"The ROC-AUC of {sa.MODELS[model]} minus that of {sa.MODELS[other]} was "
                     f"{gap:+.3f} (95% interval {low:+.3f} to {high:+.3f}, resampling babies). "
                     f"{meaning}")
    print("\n" + "\n".join(leads))
    nathan = rows[model]
    facts = {
        "expected": expected, "best": sa.MODELS[model], "best_row": table.loc[sa.MODELS[model]],
        "table": table, "contribution": given, "sumit_table": sumit_table, "bag_table": bag_table,
        "sumit_babies": first["subject_id"].nunique(), "sumit_windows": len(first),
        "unknown": len(positive), "bag_babies": positive["subject_id"].nunique(),
        "nathan_seizure": int(nathan["label"].sum()), "test_babies": nathan["subject_id"].nunique(),
        "test_windows": len(nathan), "always_no": 100 * float((nathan["label"] == 0).mean()),
        "seed": config["seed"], "leads": leads, "figure": figure,
        "reference": "The average of the nine electrodes was subtracted, which removes the "
                     "difference in electrode reference between the hospitals."
                     if config["reference"] == "car" else
                     "The electrode reference was kept as recorded."}
    report = root / "PROJECT_REPORT.docx"
    number = 2
    while report.exists():       # never replace a report that may have been edited
        report = root / f"PROJECT_REPORT_{number}.docx"
        number += 1
    write_word(report, facts)
    print(f"\nFINISHED. Your report: {report}")
    return report


if __name__ == "__main__":
    for module, package in (("docx", "python-docx"), ("matplotlib", "matplotlib")):
        try:
            __import__(module)
        except ImportError:
            print(f"Installing {package} ...")
            subprocess.run([sys.executable, "-m", "pip", "install", "-q", package], check=True)
    main()
