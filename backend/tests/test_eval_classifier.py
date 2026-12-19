from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import numpy as np
import pytest

BACKEND = Path(__file__).resolve().parents[1]


def _load_eval_classifier():
    spec = importlib.util.spec_from_file_location("eval_classifier", BACKEND / "scripts" / "eval_classifier.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


eval_classifier = _load_eval_classifier()

TOPICS = ("opportunity", "event", "concept", "news", "noise")


class TopicEmbedder:
    """One-hot vector for whichever topic token appears in the post text."""

    name = "fake"

    def embed(self, texts):
        out = np.zeros((len(texts), len(TOPICS)), dtype=np.float32)
        for i, text in enumerate(texts):
            for index, topic in enumerate(TOPICS):
                if f"topic:{topic}" in text:
                    out[i, index] = 1.0
        return out


@pytest.fixture
def datasets(tmp_path):
    seeds_path = tmp_path / "seeds.jsonl"
    holdout_path = tmp_path / "holdout.jsonl"
    seeds = [
        {"category": topic, "text": f"topic:{topic} seed example {n}"}
        for topic in TOPICS
        for n in range(3)
    ]
    holdout = [
        {"id": "h1", "title": "Hiring", "category": "opportunity", "text": "topic:opportunity role"},
        {"id": "h2", "category": "event", "text": "topic:event register for meetup"},
        {"id": "h3", "title": "Webinar", "category": "concept", "text": "topic:concept webinar explained"},
        {"id": "h4", "category": "news", "text": "topic:news announced release"},
        {"id": "h5", "category": "noise", "text": "topic:noise good vibes only"},
        {"id": "h6", "title": "Mispredicted", "category": "opportunity", "text": "topic:news final round"},
    ]
    seeds_path.write_text("\n".join(json.dumps(row) for row in seeds), encoding="utf-8")
    holdout_path.write_text("\n".join(json.dumps(row) for row in holdout), encoding="utf-8")
    return seeds_path, holdout_path


@pytest.fixture
def run_eval(monkeypatch):
    monkeypatch.setattr(eval_classifier, "load_embedder", lambda: TopicEmbedder())

    def run(*argv):
        return eval_classifier.main(list(argv))

    return run


def test_default_mode_output_is_unchanged(datasets, run_eval, monkeypatch, capsys):
    seeds_path, holdout_path = datasets
    monkeypatch.setattr(eval_classifier, "SEED_PATH", seeds_path)
    monkeypatch.setattr(eval_classifier, "HOLDOUT_PATH", holdout_path)

    assert run_eval() == 0
    output = capsys.readouterr().out
    lines = output.splitlines()
    assert lines[0] == f"{'category':<13}{'rules':>8}{'model':>8}{'posts':>8}"
    assert lines[-1].startswith("accuracy")
    assert "errors:" not in output
    assert not output.lstrip().startswith("{")


def test_json_output_contains_summary_and_classifiers(datasets, run_eval, capsys):
    seeds_path, holdout_path = datasets
    code = run_eval("--json", "--seeds", str(seeds_path), "--holdout", str(holdout_path))
    assert code == 0
    output = capsys.readouterr().out
    data = json.loads(output)

    assert data["total_posts"] == 6
    assert data["gate_passed"] is True
    assert data["summary"]["model_beats_rules"] is True
    assert data["summary"]["exit_code"] == 0
    assert data["classifiers"]["rules"]["correct"] == 3
    assert data["classifiers"]["model"]["correct"] == 5
    assert data["classifiers"]["model"]["accuracy"] == pytest.approx(5 / 6)
    assert data["categories"]["event"]["posts"] == 1
    assert "errors" not in data


def test_errors_flag_prints_misclassified_posts(datasets, run_eval, capsys):
    seeds_path, holdout_path = datasets
    code = run_eval("--errors", "--seeds", str(seeds_path), "--holdout", str(holdout_path))
    assert code == 0
    output = capsys.readouterr().out

    assert "errors:" in output
    assert "[rules]" in output
    assert "[model]" in output
    assert "h1" in output
    assert "title='Hiring'" in output
    assert "expected=opportunity" in output
    assert "predicted=noise" in output
    assert "title='Mispredicted'" in output
    assert "expected=opportunity predicted=news" in output


def test_json_with_errors_includes_structured_error_list(datasets, run_eval, capsys):
    seeds_path, holdout_path = datasets
    code = run_eval("--json", "--errors", "--seeds", str(seeds_path), "--holdout", str(holdout_path))
    assert code == 0
    data = json.loads(capsys.readouterr().out)
    errors = data["errors"]

    assert len(errors) == 4
    assert {error["classifier"] for error in errors} == {"rules", "model"}
    model_error = next(error for error in errors if error["classifier"] == "model")
    assert model_error["id"] == "h6"
    assert model_error["title"] == "Mispredicted"
    assert model_error["expected"] == "opportunity"
    assert model_error["predicted"] == "news"
    assert model_error["snippet"]
    assert model_error["text"] == "topic:news final round"


@pytest.mark.parametrize("flag", ["--seeds", "--holdout"])
def test_missing_dataset_exits_nonzero(tmp_path, flag, run_eval, capsys):
    missing = tmp_path / "missing.jsonl"
    code = run_eval(flag, str(missing))
    assert code == 2
    captured = capsys.readouterr()
    assert captured.out == ""
    assert flag.lstrip("-") in captured.err
    assert str(missing) in captured.err
