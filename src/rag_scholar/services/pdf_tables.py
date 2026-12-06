"""Preserve column labels and units on ruled PDF tables that have a readable header."""

import re
from typing import Any

from pdfplumber.page import Page


def cell_text(value: str | None) -> str:
    # Private-use icons in a cell are usually font glyphs, not part of its value.
    return " ".join(re.sub(r"[\ue000-\uf8ff]", "", value or "").split())


def labelled_rows(grid: list[list[str | None]]) -> list[str]:
    if len(grid) < 2 or len(grid[0]) < 2:
        return []
    headings = [cell_text(cell) for cell in grid[0]]
    if (
        not re.search(r"[a-zA-Z]", headings[0])
        or sum(bool(re.search(r"[a-zA-Z]", h)) for h in headings) < 2
    ):
        return []
    if any(len(h) > 90 for h in headings):
        return []
    data = grid[1:]
    subheadings = [cell_text(cell) for cell in data[0]]
    if (
        len(data) > 1
        and not subheadings[0]
        and any(subheadings)
        and not any(re.search(r"\d", cell) for cell in subheadings)
    ):
        # A merged heading can span several units, for example Distance / m / ft.
        previous = ""
        for i, (heading, unit) in enumerate(zip(headings, subheadings, strict=True)):
            previous = heading or previous
            headings[i] = f"{previous} ({unit})" if unit else heading
        data = data[1:]
    if not any(re.search(r"\d", cell_text(cell)) for row in data for cell in row):
        return []
    if any(not label.strip() for label in headings):
        return []
    return [
        " | ".join(
            f"{label}: {value}"
            for label, cell in zip(headings, row, strict=True)
            if (value := cell_text(cell))
        )
        for row in data
        if any(row)
    ]


def extract_sections(page: Page) -> list[str]:
    # Ordinary prose and complex vector drawings do not need grid detection.
    if not 6 <= len(page.edges) <= 2500:
        return []
    tables = []
    for table in page.find_tables():
        if len(table.rows) >= 2 and len(table.rows[0].cells) >= 2:
            rows = labelled_rows(table.extract())
            if rows:
                tables.append((table.bbox, rows))
    if not tables:
        return []

    def outside_tables(obj: dict[str, Any]) -> bool:
        x = (obj["x0"] + obj["x1"]) / 2
        y = (obj["top"] + obj["bottom"]) / 2
        return not any(
            left <= x <= right and top <= y <= bottom
            for (left, top, right, bottom), _ in tables
        )

    prose = page.filter(outside_tables).extract_text()
    return [prose, *(row for _, rows in tables for row in rows)]
