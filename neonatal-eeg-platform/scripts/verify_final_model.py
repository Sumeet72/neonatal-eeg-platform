"""Check that a saved final model was really trained on both datasets.

    python -m scripts.verify_final_model results/combined/NAME/final
"""
import json
import sys
from pathlib import Path

from src.training.ledger import check_evidence, digest


def verify(record, checkpoint, expected_now=None, table_hash_now=None):
    failed = list(check_evidence(record["ledger"], record["expected"]))
    if checkpoint.get("record_hash") != digest(record):
        failed.append("The checkpoint does not belong to this training record")
    if checkpoint.get("role") != "final":
        failed.append("The checkpoint is not a final fit")
    if json.loads(checkpoint.get("ledger_json", "null")) != record["ledger"]:
        failed.append("The contribution ledger inside the checkpoint differs")
    if expected_now is not None and expected_now != record["expected"]:
        failed.append("The recorded data size differs from the data on this computer")
    if table_hash_now is not None and table_hash_now != record["table_hash"]:
        failed.append("The data changed after training")
    return failed


def main():
    import torch
    from src.data.combined_table import load_table, table_hash
    from src.training.ledger import expected_contribution
    folder = Path(sys.argv[1])
    record = json.loads((folder / "training_record.json").read_text(encoding="utf-8"))
    checkpoint = torch.load(folder / "model.pt", map_location="cpu", weights_only=True)
    table = load_table(record["cross_validation"]["reference"])
    failed = verify(record, checkpoint, expected_contribution(table), table_hash(table))
    e = record["expected"]
    print(f"Nathan: {e['nathan_windows']} windows, {e['nathan_subjects']} subjects")
    print(f"Sumit non-seizure: {e['sumit_negative_windows']} windows, "
          f"{e['sumit_negative_subjects']} babies")
    for name, bag in record["ledger"]["positive_bags"].items():
        print(f"Sumit positive bag {name}: {bag['updates']} MIL updates")
    print("RESULT:", "PASSED" if not failed else "FAILED\n- " + "\n- ".join(failed))
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
