"""Download the licensed, immutable encoder for the local reader or production image."""

import hashlib
import sys
import time
from http.client import HTTPException
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import Request, urlopen

ROOT = "https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/resolve/1110a243fdf4706b3f48f1d95db1a4f5529b4d41/"
FILES = {
    "onnx/model_quint8_avx2.onnx": "b941bf19f1f1283680f449fa6a7336bb5600bdcd5f84d10ddc5cd72218a0fd21",
    "tokenizer.json": "be50c3628f2bf5bb5e3a7f17b1f74611b2561a3a27eeab05e5aa30f411572037",
}


def fetch(url: str, path: Path) -> str:
    digest = hashlib.sha256()
    # Resume a short CDN response from the last verified byte boundary.
    offset = 0
    with path.open("wb") as file:
        for attempt in range(4):
            headers = {"Range": f"bytes={offset}-"} if offset else {}
            try:
                with urlopen(Request(url, headers=headers), timeout=120) as response:
                    if offset and response.status == 200:
                        file.seek(0)
                        file.truncate()
                        offset = 0
                        digest = hashlib.sha256()
                    elif offset and not response.headers.get(
                        "Content-Range", ""
                    ).startswith(f"bytes {offset}-"):
                        raise ValueError("Unexpected range in the encoder download")
                    expected = response.headers.get("Content-Length")
                    before = offset
                    while chunk := response.read(1048576):
                        digest.update(chunk)
                        file.write(chunk)
                        offset += len(chunk)
                    if expected is None or offset - before == int(expected):
                        return digest.hexdigest()
            except (OSError, HTTPException):
                if attempt == 3:
                    raise
            if attempt < 3:
                time.sleep(2**attempt)
    raise OSError(f"Incomplete model bundle file {path.name}")


if __name__ == "__main__":
    directory = Path(sys.argv[1])
    directory.mkdir(parents=True, exist_ok=True)
    for filename, expected in FILES.items():
        target = directory / ("model.onnx" if filename.endswith(".onnx") else filename)
        if (
            target.exists()
            and hashlib.sha256(target.read_bytes()).hexdigest() == expected
        ):
            continue
        with NamedTemporaryFile(dir=directory, delete=False) as temp_file:
            temporary = Path(temp_file.name)
        try:
            if fetch(ROOT + filename, temporary) != expected:
                raise ValueError(f"Checksum mismatch for {filename}")
            temporary.chmod(0o644)
            temporary.replace(target)
        finally:
            temporary.unlink(missing_ok=True)
    for name, url in {
        "MODEL-CARD.md": ROOT + "README.md",
        "LICENSE": "https://www.apache.org/licenses/LICENSE-2.0.txt",
    }.items():
        path = directory / name
        if not path.exists() or path.stat().st_size == 0:
            fetch(url, path)
