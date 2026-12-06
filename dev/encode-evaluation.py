"""Encode a batch of evaluation queries and passages with the reader's offline model."""

import base64
import json
import os
import sys
from pathlib import Path

import numpy as np

from rag_scholar.services.cpu_embeddings import encode


def main() -> None:
    directory = Path(os.environ.get("RAG_ENCODER_DIR", ".cache/rag-scholar/minilm"))
    vectors = np.asarray(encode(json.load(sys.stdin), directory), dtype=np.float32)
    peaks = np.maximum(np.abs(vectors).max(axis=1, keepdims=True), 1e-12)
    packed = np.rint(127 * vectors / peaks).astype(np.int8)
    print(base64.b64encode(packed.tobytes()).decode("ascii"))


if __name__ == "__main__":
    main()
