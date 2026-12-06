"""Build the native reader's Core ML model and vocabulary from the pinned MobileBERT checkpoint."""
import argparse
import hashlib
import pathlib
import shutil
import tempfile
import urllib.request
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

import coremltools as ct
import numpy as np
import torch
from transformers import AutoModelForQuestionAnswering

REVISION = "6d49c30d06c6042041039f6fe076b011f0c2053c"
BASE = f"https://huggingface.co/csarron/mobilebert-uncased-squad-v2/resolve/{REVISION}/"
TARGET = pathlib.Path(__file__).resolve().parent / "RAGScholar/RAGScholar/ReadingAssets"
CHECKSUMS = {
    "config.json": "3ac196c44711dc206bd7d21704cc5753c95018b9d8d4aefb1d2c3b0e413b0ad1",
    "model.safetensors": "5a9adc5001ddb8b9760606c20ac9bb2109e1eb292a3d914c9816235daa218269",
    "vocab.txt": "07eced375cec144d27c900241f3e339478dec958f92fddbc551f295c992038a3",
}


def fetch_checked(folder, name, checksum):
    target = folder / name
    def matches(path):
        with path.open("rb") as content:
            digest = hashlib.sha256()
            for block in iter(lambda: content.read(1024 * 1024), b""):
                digest.update(block)
        return digest.hexdigest() == checksum
    if target.is_file() and matches(target):
        return
    with tempfile.NamedTemporaryFile(dir=folder, delete=False) as temp:
        part = pathlib.Path(temp.name)
    try:
        urllib.request.urlretrieve(BASE + name, part)
        if not matches(part):
            raise ValueError(f"Incomplete or incorrect checkpoint file: {name}")
        part.replace(target)
    finally:
        part.unlink(missing_ok=True)


class SpanModel(torch.nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model.eval()

    def forward(self, input_ids, attention_mask, token_type_ids):
        result = self.model(input_ids, attention_mask, token_type_ids, return_dict=False)
        return result[0], result[1]


def convert(folder):
    TARGET.mkdir(exist_ok=True)
    for name, checksum in CHECKSUMS.items():
        fetch_checked(folder, name, checksum)
    torch.set_num_threads(2)
    model = SpanModel(AutoModelForQuestionAnswering.from_pretrained(folder)).eval()
    shape = (1, 192)
    inputs = (torch.ones(shape, dtype=torch.int32), torch.ones(shape, dtype=torch.int32), torch.zeros(shape, dtype=torch.int32))
    with torch.no_grad():
        traced = torch.jit.trace(model, inputs, strict=False)
    native = ct.convert(
        traced,
        inputs=[ct.TensorType(name=name, shape=shape, dtype=np.int32) for name in ("input_ids", "attention_mask", "token_type_ids")],
        outputs=[ct.TensorType(name="start_logits"), ct.TensorType(name="end_logits")],
        minimum_deployment_target=ct.target.iOS17,
        # Float16 overflows MobileBERT's no-normalisation layers on the CPU.
        compute_precision=ct.precision.FLOAT32,
    )
    native.short_description = "MobileBERT extractive question answering on SQuAD 2."
    native.author = "csarron (fine-tuning), Google (MobileBERT)"
    native.license = "MIT (fine-tuning), Apache-2.0 (MobileBERT)"
    native.user_defined_metadata["checkpoint"] = REVISION
    native.save(str(TARGET / "PassageModel.mlpackage"))
    shutil.copyfile(folder / "vocab.txt", TARGET / "passage-vocab.txt")
    write_credits()


def write_credits():
    licences = TARGET.parents[3] / "frontend/public/reader-licences"
    notice = ("MobileBERT from Google Research, fine-tuned on SQuAD 2 by csarron.\n"
              f"Source: {BASE}\nConverted for Core ML with full-precision weights.\n\n")
    for name in ("MobileBERT-MIT.txt", "Apache-2.0.txt"):
        notice += (licences / name).read_text() + "\n"
    (TARGET / "ModelNotes.txt").write_text(notice)


def archive(destination):
    with ZipFile(destination, "w") as bundle:
        for file in sorted(TARGET.rglob("*")):
            if file.is_file() and not any(part.startswith(".") for part in file.relative_to(TARGET).parts):
                entry = ZipInfo(file.relative_to(TARGET).as_posix(), date_time=(2026, 1, 1, 0, 0, 0))
                entry.compress_type = ZIP_DEFLATED
                bundle.writestr(entry, file.read_bytes())


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--checkpoint", type=pathlib.Path, help="Cache directory for the pinned checkpoint")
    parser.add_argument("--archive", type=pathlib.Path, help="Zip the existing model for an iOS build")
    args = parser.parse_args()
    if args.archive:
        if not (TARGET / "PassageModel.mlpackage/Manifest.json").is_file():
            parser.error("Convert the model before distributing it.")
        write_credits()
        archive(args.archive)
    elif args.checkpoint:
        args.checkpoint.mkdir(parents=True, exist_ok=True)
        convert(args.checkpoint)
    else:
        with tempfile.TemporaryDirectory() as tmp:
            convert(pathlib.Path(tmp))
