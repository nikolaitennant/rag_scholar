"""Run source-grounded reading checks against a disposable local emulator account."""

import re
import secrets
from dataclasses import dataclass
from pathlib import Path
from uuid import uuid4

import httpx
from smoke import API, sign_in

MERIDIAN = "Meridian field notes.pdf"
TAMBER = "Tamber log.txt"
FREQUENCY = (MERIDIAN, 2, r"\b713\b")
SECOND_FREQUENCY = (TAMBER, None, r"\b311\b")


@dataclass(frozen=True)
class Case:
    question: str
    # Each item must occur in the answer AND its own cited source on the specified page.
    evidence: tuple[tuple[str, int | None, str], ...] = ()


CASES = [
    Case("What calibration frequency does the Meridian instrument use?", (FREQUENCY,)),
    Case("How many days did the survey last?", ((MERIDIAN, 1, r"\b(?:twelve|12)\b"),)),
    Case("What was the purchase price of the Meridian instrument in euros?"),
    Case("Who signed the Meridian calibration report?"),
    Case(
        "What calibration frequencies do the Meridian instrument and the Tamber sensor use? Give both, with their sources.",
        (FREQUENCY, SECOND_FREQUENCY),
    ),
    Case("Was the Meridian instrument set to 311 hertz?", (FREQUENCY,)),
    Case(
        "Where was the Tamber sensor installed?", ((TAMBER, None, r"western station"),)
    ),
    Case("On what date was the Tamber sensor ordered?"),
]


def passes(case: Case, reply: dict) -> bool:
    answer = reply["response"].lower()
    citations = reply["citations"]
    if not case.evidence:
        return not citations and answer.startswith(
            ("i couldn't verify", "i couldn't find a supporting passage")
        )
    fragments = {
        number: fragment
        for fragment, number in re.findall(r"([^\]]*?)\[cite:(\d+)\]", answer)
    }
    for source, page, pattern in case.evidence:
        if not any(
            item["source"] == source
            and item.get("page") == page
            and re.search(pattern, item["preview"], re.I)
            and re.search(pattern, fragments.get(str(item["id"]), ""))
            for item in citations
        ):
            return False
    return True


def main() -> None:
    headers = sign_in(
        "signUp", f"evaluation-{uuid4().hex}@example.test", secrets.token_urlsafe(20)
    )
    files = [
        (
            MERIDIAN,
            (Path(__file__).parent / "fixtures/instrument-notes.pdf").read_bytes(),
            "application/pdf",
        ),
        (
            TAMBER,
            b"Tamber deployment log. The Tamber sensor uses a calibration frequency of 311 hertz. This sensor was installed in the western station.",
            "text/plain",
        ),
    ]
    failed = []
    with httpx.Client(base_url=API, headers=headers, timeout=110) as reader:
        for file in files:
            reader.post("/documents/upload", files={"file": file}).raise_for_status()
        for case in CASES:
            result = reader.post("/chat/chat", json={"query": case.question})
            result.raise_for_status()
            answer = result.json()
            ok = passes(case, answer)
            print(
                f"{'PASS' if ok else 'FAIL'}  {case.question}  {answer['response']}",
                flush=True,
            )
            if not ok:
                failed.append(case.question)
    print(f"{len(CASES) - len(failed)}/{len(CASES)} passed")
    if failed:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
