"""Does the local model, trained on the seed posts alone, beat the keyword rules? Exit code 1 if it does not.

    cd backend && uv run python scripts/eval_classifier.py
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

from oppwire.learn.embedder import load_embedder  # noqa: E402
from oppwire.learn.learner import SEED_PATH  # noqa: E402
from oppwire.learn.model import fit  # noqa: E402
from oppwire.llm.base import PostView, UserPrefs  # noqa: E402
from oppwire.llm.builtin import classify_builtin  # noqa: E402

HOLDOUT_PATH = BACKEND / "tests" / "data" / "holdout_posts.jsonl"


def read(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Evaluate the learned classifier against the keyword rules.")
    parser.add_argument("--errors", action="store_true", help="Print misclassified holdout posts.")
    parser.add_argument("--json", action="store_true", help="Emit machine-readable JSON to stdout.")
    parser.add_argument("--seeds", type=Path, default=None, help="Override the seed dataset path.")
    parser.add_argument("--holdout", type=Path, default=None, help="Override the holdout dataset path.")
    return parser


def _error_entry(item: dict, index: int, post_id: str, classifier: str, expected: str, predicted: str) -> dict:
    text = item["text"]
    return {
        "index": index,
        "id": post_id,
        "title": item.get("title"),
        "text": text,
        "snippet": text[:120],
        "expected": expected,
        "predicted": predicted,
        "classifier": classifier,
    }


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    seeds_path = args.seeds if args.seeds is not None else SEED_PATH
    holdout_path = args.holdout if args.holdout is not None else HOLDOUT_PATH
    for name, path in (("seeds", seeds_path), ("holdout", holdout_path)):
        if not path.exists():
            print(f"Error: {name} dataset not found: {path}", file=sys.stderr)
            return 2
        if not path.is_file():
            print(f"Error: {name} dataset is not a file: {path}", file=sys.stderr)
            return 2

    seeds, holdout = read(seeds_path), read(holdout_path)
    embedder = load_embedder()
    head = fit(embedder.embed([s["text"] for s in seeds]), [s["category"] for s in seeds], np.ones(len(seeds)))
    probabilities = head.proba(embedder.embed([h["text"] for h in holdout]))
    right: dict[str, list[int]] = {}
    errors: list[dict] = []
    for index, (item, row) in enumerate(zip(holdout, probabilities), 1):
        post_id = str(item.get("id") or f"holdout-{index}")
        post = PostView(id=post_id, source="x", text=item["text"])
        best = int(row.argmax())
        rules = classify_builtin(post, UserPrefs()).category
        model = classify_builtin(post, UserPrefs(), learned=(head.classes[best], float(row[best]))).category
        expected = item["category"]
        score = right.setdefault(expected, [0, 0, 0])
        score[0] += rules == expected
        score[1] += model == expected
        score[2] += 1
        if args.errors:
            if rules != expected:
                errors.append(_error_entry(item, index, post_id, "rules", expected, rules))
            if model != expected:
                errors.append(_error_entry(item, index, post_id, "model", expected, model))
    total = np.array(list(right.values())).sum(axis=0)
    passed = bool(total[1] > total[0])
    exit_code = 0 if passed else 1

    if args.json:
        rules_accuracy = float(total[0] / total[2])
        model_accuracy = float(total[1] / total[2])
        payload = {
            "seeds": str(seeds_path),
            "holdout": str(holdout_path),
            "rules_accuracy": rules_accuracy,
            "model_accuracy": model_accuracy,
            "total_posts": int(total[2]),
            "gate_passed": passed,
            "summary": {
                "rules_accuracy": rules_accuracy,
                "model_accuracy": model_accuracy,
                "total_posts": int(total[2]),
                "model_beats_rules": passed,
                "gate_passed": passed,
                "exit_code": exit_code,
            },
            "classifiers": {
                "rules": {"correct": int(total[0]), "total": int(total[2]), "accuracy": rules_accuracy},
                "model": {"correct": int(total[1]), "total": int(total[2]), "accuracy": model_accuracy},
            },
            "categories": {
                category: {
                    "rules": int(rules),
                    "model": int(model),
                    "posts": int(n),
                    "rules_accuracy": float(rules / n),
                    "model_accuracy": float(model / n),
                }
                for category, (rules, model, n) in right.items()
            },
            "gate": {"model_beats_rules": passed, "exit_code": exit_code},
        }
        if args.errors:
            payload["errors"] = errors
        print(json.dumps(payload, ensure_ascii=False))
        return exit_code

    print(f"{'category':<13}{'rules':>8}{'model':>8}{'posts':>8}")
    for category, (rules, model, n) in right.items():
        print(f"{category:<13}{rules:>8}{model:>8}{n:>8}")
    print(f"{'accuracy':<13}{total[0] / total[2]:>8.0%}{total[1] / total[2]:>8.0%}{total[2]:>8}")
    if args.errors:
        print("errors:")
        for error in errors:
            title = f" title={error['title']!r}" if error["title"] else ""
            print(f"[{error['classifier']}] {error['id']}{title} expected={error['expected']} "
                  f"predicted={error['predicted']} text={error['snippet']!r}")
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
