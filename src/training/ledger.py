"""Counts what each dataset really contributed, as batches are used."""
import hashlib
import json
from collections import defaultdict

COMPONENTS = ("nathan_windows", "sumit_negative_windows", "bags")


class ContributionLedger:
    def __init__(self):
        self._c = {name: {"optimiser_steps": 0, "samples_drawn": 0, "loss_sum": 0.0,
                          "grad_norm_sum": 0.0, "grad_norm_count": 0,
                          "epoch_ids": set(), "subjects": set(), "recordings": set()}
                   for name in COMPONENTS}
        self._bags = defaultdict(lambda: {"updates": 0, "grad_norm_sum": 0.0, "epoch_ids": set()})
        self.unknown_labels_in_window_losses = 0

    def window_batch(self, component, rows, loss, grad_norm=None):
        labels = [r["label"] for r in rows]
        unknown = sum(label not in (0, 1) for label in labels)
        self.unknown_labels_in_window_losses += unknown
        if unknown:
            raise RuntimeError("An unknown (-1) window reached a window-level loss.")
        expected = "nathan" if component == "nathan_windows" else "sumit"
        if any(r["dataset"] != expected for r in rows):
            raise RuntimeError(f"Wrong dataset in the {component} loss.")
        if expected == "sumit" and any(labels):
            raise RuntimeError("A Sumit window carries a seizure label.")
        self._add(component, rows, loss, grad_norm)

    def bag(self, rows, positive, loss, grad_norm):
        """One recording used in the bag loss. Every window was scored for selection."""
        recordings = {r["recording"] for r in rows}
        if len(recordings) != 1:
            raise RuntimeError("A bag must hold exactly one recording.")
        if positive and any(r["label"] != -1 for r in rows):
            raise RuntimeError("A positive Sumit bag may only hold unknown windows.")
        self._add("bags", rows, loss, grad_norm)
        if positive:
            entry = self._bags[recordings.pop()]
            entry["updates"] += 1
            entry["grad_norm_sum"] += float(grad_norm)
            entry["epoch_ids"].update(int(r["epoch_id"]) for r in rows)

    def _add(self, component, rows, loss, grad_norm):
        c = self._c[component]
        c["optimiser_steps"] += 1
        c["samples_drawn"] += len(rows)
        c["loss_sum"] += float(loss)
        if grad_norm is not None:
            c["grad_norm_sum"] += float(grad_norm)
            c["grad_norm_count"] += 1
        for r in rows:
            c["epoch_ids"].add(int(r["epoch_id"]))
            c["subjects"].add(str(r["subject_id"]))
            c["recordings"].add(str(r["recording"]))

    def summary(self):
        out = {"unknown_labels_in_window_losses": self.unknown_labels_in_window_losses,
               "components": {}, "positive_bags": {}}
        for name, c in self._c.items():
            steps = max(c["optimiser_steps"], 1)
            out["components"][name] = {
                "optimiser_steps": c["optimiser_steps"], "samples_drawn": c["samples_drawn"],
                "unique_windows": len(c["epoch_ids"]), "recordings": len(c["recordings"]),
                "subjects": len(c["subjects"]), "mean_loss": c["loss_sum"] / steps,
                "mean_grad_norm": c["grad_norm_sum"] / c["grad_norm_count"]
                if c["grad_norm_count"] else None}
        for name, b in sorted(self._bags.items()):
            out["positive_bags"][name] = {
                "updates": b["updates"], "unique_windows": len(b["epoch_ids"]),
                "mean_grad_norm": b["grad_norm_sum"] / b["updates"]}
        return out


def digest(data):
    return hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()


def expected_contribution(table):
    """What a complete final fit must show, taken from the data and not typed in."""
    nathan = table[table["dataset"] == "nathan"]
    sumit = table[table["dataset"] == "sumit"]
    negative = sumit[~sumit["recording_positive"]]
    positive = sumit[sumit["recording_positive"]]
    return {"nathan_windows": len(nathan), "nathan_subjects": int(nathan["subject_id"].nunique()),
            "sumit_negative_windows": len(negative),
            "sumit_negative_subjects": int(negative["subject_id"].nunique()),
            "positive_bags": {str(k): int(v) for k, v in
                              positive.groupby("recording").size().items()}}


def check_evidence(ledger, expected):
    """Return the list of failed requirements. Empty means both datasets are proven."""
    failed = []
    n = ledger["components"]["nathan_windows"]
    s = ledger["components"]["sumit_negative_windows"]

    def need(ok, message):
        if not ok:
            failed.append(message)

    need(n["unique_windows"] == expected["nathan_windows"],
         f"Nathan: {n['unique_windows']} of {expected['nathan_windows']} windows used")
    need(n["subjects"] == expected["nathan_subjects"], "Nathan: some subjects were never used")
    need((n["mean_grad_norm"] or 0) > 0, "Nathan: no gradient recorded")
    need(s["unique_windows"] == expected["sumit_negative_windows"],
         f"Sumit non-seizure: {s['unique_windows']} of "
         f"{expected['sumit_negative_windows']} windows used")
    need(s["subjects"] == expected["sumit_negative_subjects"],
         "Sumit non-seizure: some babies were never used")
    need((s["mean_grad_norm"] or 0) > 0, "Sumit non-seizure: no gradient recorded")
    need(bool(expected["positive_bags"]), "No positive Sumit recording in the data")
    for name, size in expected["positive_bags"].items():
        bag = ledger["positive_bags"].get(name)
        need(bag is not None and bag["updates"] > 0, f"Bag {name}: no MIL update")
        if bag:
            need(bag["unique_windows"] == size, f"Bag {name}: not every window was scored")
            need(bag["mean_grad_norm"] > 0, f"Bag {name}: no gradient recorded")
    need(ledger["unknown_labels_in_window_losses"] == 0,
         "Unknown (-1) windows reached a window-level loss")
    return failed
