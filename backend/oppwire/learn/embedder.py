"""Turns post text into vectors with multilingual-e5-small, run locally. Post text never leaves the machine."""
from __future__ import annotations

import numpy as np

MODEL_REPO = "Xenova/multilingual-e5-small"
REVISION = "761b726dd34fb83930e26aab4e9ac3899aa1fa78"  # pinned: a different model would make stored vectors meaningless
BATCH = 32


class ModelUnavailable(Exception):
    pass


class OnnxEmbedder:
    name = "multilingual-e5-small"

    def __init__(self, session, tokenizer):
        self.session, self.tokenizer = session, tokenizer
        self.inputs = {i.name for i in session.get_inputs()}

    def embed(self, texts: list[str]) -> np.ndarray:
        out = []
        for start in range(0, len(texts), BATCH):
            # e5 was trained with this prefix; without it similarities are noticeably worse.
            batch = self.tokenizer.encode_batch([f"query: {t}" for t in texts[start:start + BATCH]])
            feed = {"input_ids": np.array([e.ids for e in batch], dtype=np.int64),
                    "attention_mask": np.array([e.attention_mask for e in batch], dtype=np.int64),
                    "token_type_ids": np.array([e.type_ids for e in batch], dtype=np.int64)}
            hidden = self.session.run(None, {k: v for k, v in feed.items() if k in self.inputs})[0]
            mask = feed["attention_mask"][..., None].astype(np.float32)
            pooled = (hidden * mask).sum(axis=1) / mask.sum(axis=1)
            out.append(pooled / np.linalg.norm(pooled, axis=1, keepdims=True))
        return np.concatenate(out).astype(np.float32) if out else np.zeros((0, 384), dtype=np.float32)


def load_embedder() -> OnnxEmbedder:
    """Downloads the model the first time (about 120 MB), then loads it from the cache."""
    try:
        import onnxruntime  # slow to import
        from huggingface_hub import hf_hub_download
        from tokenizers import Tokenizer

        model, words = (hf_hub_download(MODEL_REPO, name, revision=REVISION)
                        for name in ("onnx/model_quantized.onnx", "tokenizer.json"))
        tokenizer = Tokenizer.from_file(words)
        tokenizer.enable_truncation(max_length=512)
        tokenizer.enable_padding(pad_id=tokenizer.token_to_id("<pad>"), pad_token="<pad>")
        return OnnxEmbedder(onnxruntime.InferenceSession(model, providers=["CPUExecutionProvider"]), tokenizer)
    except Exception as e:  # noqa: BLE001 - any load failure means the local model is unavailable
        raise ModelUnavailable(f"The local model could not be loaded ({type(e).__name__}).") from None
