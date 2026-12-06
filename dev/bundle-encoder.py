"""Download the licensed, immutable encoder into the production image at build time."""

import hashlib
import sys
from pathlib import Path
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
        for _ in range(4):
            headers = {"Range": f"bytes={offset}-"} if offset else {}
            with urlopen(Request(url, headers=headers), timeout=120) as response:
                if offset and not (
                    response.status == 206
                    and response.headers.get("Content-Range", "").startswith(
                        f"bytes {offset}-"
                    )
                ):
                    raise OSError("The download could not be resumed")
                expected = response.headers.get("Content-Length")
                before = offset
                while chunk := response.read(1048576):
                    digest.update(chunk)
                    file.write(chunk)
                    offset += len(chunk)
                if expected is None or offset - before == int(expected):
                    break
        else:
            raise OSError(f"Incomplete model bundle file {path.name}")
    return digest.hexdigest()


if __name__ == "__main__":
    directory = Path(sys.argv[1])
    directory.mkdir(parents=True, exist_ok=True)
    for filename, expected in FILES.items():
        target = directory / ("model.onnx" if filename.endswith(".onnx") else filename)
        if fetch(ROOT + filename, target) != expected:
            raise ValueError(f"Checksum mismatch for {filename}")
    fetch(ROOT + "README.md", directory / "MODEL-CARD.md")
    fetch("https://www.apache.org/licenses/LICENSE-2.0.txt", directory / "LICENSE")
