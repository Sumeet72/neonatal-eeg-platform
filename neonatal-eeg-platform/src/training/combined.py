"""Training on both datasets at once.

Each optimiser step uses Nathan windows and Sumit non-seizure windows. At least
every `bag_every` steps it also uses one positive Sumit recording and one negative
recording through a recording-level (MIL) loss.

    total = nathan + sumit_weight * sumit_negative + bag_weight * bags
"""
import random

import numpy as np
import pandas as pd
import torch
import torch.nn.functional as F

from src.evaluation.combined_metrics import mean_subject
from src.pipeline.spec import FULL_SHAPE
from src.training.ledger import ContributionLedger

DEFAULTS = {"batch_nathan": 24, "batch_sumit": 8, "lr": 1e-4, "weight_decay": 1e-4,
            "sumit_weight": 0.25, "bag_weight": 0.1, "bag_every": 20, "bag_top_k": 4,
            "bag_warmup_epochs": 1, "clip": 5.0}


def seed_everything(seed):
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    torch.cuda.manual_seed_all(seed)
    torch.backends.cudnn.deterministic = True
    torch.backends.cudnn.benchmark = False


def load_batch(rows, spec, device):
    tensors = []
    for r in rows:
        x = torch.load(r["cache_file"], map_location="cpu", weights_only=True).float()
        if tuple(x.shape) != FULL_SHAPE or not torch.isfinite(x).all():
            raise RuntimeError(f"Bad cached tensor: {r['cache_file']}")
        tensors.append(spec.crop(x))
    return torch.stack(tensors).to(device)


def cycle(rows, size, rng):
    """Endless batches. Every row is used once before any row repeats."""
    queue = []
    while True:
        while len(queue) < size:
            queue.extend(rows[i] for i in rng.permutation(len(rows)))
        yield queue[:size]
        del queue[:size]


def margins(logits):
    return logits[:, 1] - logits[:, 0]


def bag_loss(selected_margins, positive):
    """Mean margin of a recording's highest-scoring windows against its label."""
    target = torch.full((1,), float(positive), device=selected_margins.device)
    return F.binary_cross_entropy_with_logits(selected_margins.mean().reshape(1), target)


@torch.no_grad()
def score_rows(model, rows, spec, device, batch=64):
    was_training = model.training
    model.eval()
    out = [margins(model(load_batch(rows[i:i + batch], spec, device))).cpu()
           for i in range(0, len(rows), batch)]
    model.train(was_training)
    return torch.cat(out)


def predict_frame(model, frame, spec, device):
    if frame.empty:
        return frame.assign(probability=pd.Series(dtype=float))
    values = torch.sigmoid(score_rows(model, frame.to_dict("records"), spec, device))
    keep = ["epoch_id", "dataset", "subject_id", "recording", "recording_positive",
            "start_second", "label"]
    return frame[keep].assign(probability=values.numpy())


def grad_norm(loss, parameters):
    grads = torch.autograd.grad(loss, parameters, retain_graph=True)
    return float(torch.sqrt(sum((g ** 2).sum() for g in grads)))


def train_combined(model, train, spec, device, epochs, seed, config=None, validation=None,
                   patience=None, log=print):
    """Returns (history, ledger summary of the kept epochs, best epoch).

    With `validation`, the epoch with the best mean per-subject PR-AUC on Nathan
    validation subjects is kept. Without it, the last epoch is kept. Epochs before
    the recording-level loss starts are never kept.
    """
    cfg = {**DEFAULTS, **(config or {})}
    rng = np.random.default_rng(seed)
    nathan = train[train["dataset"] == "nathan"].to_dict("records")
    sumit = train[train["dataset"] == "sumit"]
    negative = sumit[~sumit["recording_positive"]]
    sumit_rows = negative.to_dict("records")
    positive_bags = [g.to_dict("records") for _, g in
                     sumit[sumit["recording_positive"]].groupby("recording")]
    negative_bags = [g.to_dict("records") for _, g in negative.groupby("recording")]
    if not nathan or not sumit_rows or not positive_bags:
        raise RuntimeError("Combined training needs Nathan windows, Sumit non-seizure windows "
                           "and at least one positive Sumit recording.")
    counts = np.bincount([r["label"] for r in nathan], minlength=2)
    if counts.min() == 0:
        raise RuntimeError("Nathan training windows must include both classes.")
    # Class weights come from Nathan alone; adding Sumit must not change them.
    weights = torch.tensor(counts.sum() / (2.0 * counts), dtype=torch.float32, device=device)

    optimiser = torch.optim.AdamW(model.parameters(), lr=cfg["lr"],
                                  weight_decay=cfg["weight_decay"])
    head = [p for p in model.parameters() if p.requires_grad][-2:]
    sumit_batches = cycle(sumit_rows, cfg["batch_sumit"], rng)
    positive_cycle, negative_cycle = cycle(positive_bags, 1, rng), cycle(negative_bags, 1, rng)
    ledger, history = ContributionLedger(), []
    best = {"score": -np.inf, "epoch": 0, "state": None, "ledger": None}
    step = 0
    # Often enough that every positive recording is used in each MIL epoch.
    steps_per_epoch = -(-len(nathan) // cfg["batch_nathan"])
    bag_every = min(cfg["bag_every"], max(1, steps_per_epoch // len(positive_bags)))
    for epoch in range(1, epochs + 1):
        model.train()
        order = rng.permutation(len(nathan))
        sums, n_steps, n_bags = np.zeros(3), 0, 0
        use_bags = epoch > cfg["bag_warmup_epochs"] or epochs <= cfg["bag_warmup_epochs"]
        for start in range(0, len(order), cfg["batch_nathan"]):
            n_rows = [nathan[i] for i in order[start:start + cfg["batch_nathan"]]]
            s_rows = next(sumit_batches)
            parts, chosen = [n_rows, s_rows], []
            if use_bags and n_steps % bag_every == 0:
                for bag, label in ((next(positive_cycle)[0], 1), (next(negative_cycle)[0], 0)):
                    k = min(cfg["bag_top_k"], len(bag))
                    top = score_rows(model, bag, spec, device).topk(k).indices.tolist()
                    parts.append([bag[i] for i in top])
                    chosen.append((bag, label))
            logits = model(load_batch([r for p in parts for r in p], spec, device))
            pieces = torch.split(logits, [len(p) for p in parts])
            y = torch.tensor([r["label"] for r in n_rows], device=device)
            loss_n = F.cross_entropy(pieces[0], y, weight=weights)
            loss_s = F.cross_entropy(pieces[1], torch.zeros(len(s_rows), dtype=torch.long,
                                                            device=device))
            total = loss_n + cfg["sumit_weight"] * loss_s
            measure = n_steps % bag_every == 0
            norms = [grad_norm(v, head) if measure else None for v in (loss_n, loss_s)]
            # The ledger rejects -1 labels and wrong datasets before any weight changes.
            ledger.window_batch("nathan_windows", n_rows, loss_n.detach(), norms[0])
            ledger.window_batch("sumit_negative_windows", s_rows, loss_s.detach(), norms[1])
            for (bag, label), piece in zip(chosen, pieces[2:]):
                loss_b = bag_loss(margins(piece), label)
                ledger.bag(bag, label == 1, loss_b.detach(), grad_norm(loss_b, head))
                total = total + cfg["bag_weight"] * loss_b / len(chosen)
                sums[2] += float(loss_b.detach())
                n_bags += 1
            if not torch.isfinite(total):
                raise RuntimeError(f"Loss became non-finite at step {step}.")
            optimiser.zero_grad(set_to_none=True)
            total.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), cfg["clip"])
            optimiser.step()
            sums[:2] += [float(loss_n.detach()), float(loss_s.detach())]
            n_steps += 1
            step += 1
        item = {"epoch": epoch, "steps": n_steps, "loss_nathan": float(sums[0] / n_steps),
                "loss_sumit_negative": float(sums[1] / n_steps),
                "loss_bags": float(sums[2] / n_bags) if n_bags else None, "bag_updates": n_bags}
        score = float(epoch)
        if validation is not None:
            frame = predict_frame(model, validation, spec, device)
            item["val_mean_subject_pr_auc"] = mean_subject(frame, "pr_auc")
            item["val_mean_subject_roc_auc"] = mean_subject(frame, "roc_auc")
            score = item["val_mean_subject_pr_auc"]
            if score is None:
                raise RuntimeError("No validation subject has both classes.")
        history.append(item)
        log(item)
        if not use_bags:
            continue                 # an epoch without MIL can never be the kept model
        if score > best["score"]:
            best = {"score": score, "epoch": epoch, "ledger": ledger.summary(),
                    "state": {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}}
        elif patience and epoch - best["epoch"] >= patience:
            break
    model.load_state_dict(best["state"])
    return history, best["ledger"], best["epoch"]
