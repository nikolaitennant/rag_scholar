"""Sentence embeddings for the CPU-only hosted reader."""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from onnxruntime import InferenceSession
    from tokenizers import Tokenizer

MODEL_ID = "sentence-transformers/all-MiniLM-L6-v2@1110a243"
MODEL_DIR = Path(os.environ.get("RAG_ENCODER_DIR", "/opt/rag-scholar/minilm"))


@lru_cache(maxsize=1)
def load_encoder(directory: Path) -> tuple[Tokenizer, InferenceSession]:
    import onnxruntime as ort
    from tokenizers import Tokenizer

    tokenizer = Tokenizer.from_file(str(directory / "tokenizer.json"))
    tokenizer.enable_truncation(max_length=256)
    tokenizer.enable_padding(pad_id=0, pad_token="[PAD]")
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    options.inter_op_num_threads = 1
    options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    session = ort.InferenceSession(
        str(directory / "model.onnx"), options, providers=["CPUExecutionProvider"]
    )
    return tokenizer, session


def encode(texts: list[str], directory: Path = MODEL_DIR) -> list[list[float]]:
    import numpy as np

    tokenizer, session = load_encoder(directory)
    embeddings = []
    for start in range(0, len(texts), 4):
        batch = tokenizer.encode_batch(texts[start : start + 4])
        mask = np.asarray([item.attention_mask for item in batch], dtype=np.int64)
        inputs = {
            "input_ids": np.asarray([item.ids for item in batch], dtype=np.int64),
            "token_type_ids": np.asarray(
                [item.type_ids for item in batch], dtype=np.int64
            ),
            "attention_mask": mask,
        }
        states = session.run(None, inputs)[0]
        weights = mask[:, :, None].astype(states.dtype)
        pooled = (states * weights).sum(axis=1) / weights.sum(axis=1)
        unit = pooled / np.maximum(np.linalg.norm(pooled, axis=1, keepdims=True), 1e-12)
        embeddings.extend(unit.tolist())
    return embeddings
