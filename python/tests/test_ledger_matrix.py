"""Versioned 225-case ledger matrix and tabular edge-case regressions (TASK-0035 Phase D)."""

from __future__ import annotations

import csv
from fractions import Fraction
from io import BytesIO, StringIO
import math

from openpyxl import Workbook
import pytest

from incagen_extract.analyze import CalculationError, analyze_table
from incagen_extract.extract import ExtractionError, extract_document
from incagen_extract.server import calculate_request

GROUPS = {
    "tr": ("İstanbul", "İzmir"),
    "en": ("Cloud", "Service"),
    "de": ("München", "Köln"),
    "es": ("Málaga", "Córdoba"),
    "ar": ("السحابة", "الخدمات"),
}
LAYOUTS = ("csv-comma", "csv-bom-crlf", "csv-multiline", "xlsx-sheet", "xlsx-sparse")
AMOUNTS = (123_457, -123_452, 10_703, 0, 0)


def _amount_text(cents: int, style: str) -> str:
    """Format integer cents explicitly for plain, en, or tr number formats."""
    whole, minor = divmod(abs(cents), 100)
    digits = str(whole) if style == "plain" else f"{whole:,}"
    value = f"{'-' if cents < 0 else ''}{digits}.{minor:02}"
    return value.translate(str.maketrans(",.", ".,")) if style == "tr" else value


def _build_matrix_source(layout: str, groups: tuple[str, str], style: str):
    """Build deterministic CSV/XLSX input bytes and expected physical row numbers."""
    rows = [(groups[i >= 2], _amount_text(cents, style), "ok") for i, cents in enumerate(AMOUNTS)]
    if layout.startswith("xlsx"):
        book = Workbook()
        unrelated = book.active
        unrelated.title = "Out of scope"
        unrelated.append(["Group", "Amount", "Notes"])
        unrelated.append(["Outside", "999999.00", "never included"])
        name = "Hizmet €" if layout == "xlsx-sparse" else "Services"
        selected = book.create_sheet(name)
        selected.append(["Group", "Amount", "Notes"])
        positions = [2, 3, 5, 9, 10] if layout == "xlsx-sparse" else [2, 3, 4, 5, 6]
        for physical, row in zip(positions, rows):
            for column, cell in enumerate(row, start=1):
                selected.cell(physical, column, cell)
        buffer = BytesIO()
        book.save(buffer)
        return "test.xlsx", name, buffer.getvalue(), positions

    stream = StringIO(newline="")
    delimiter = ";" if layout == "csv-bom-crlf" else ","
    newline = "\r\n" if layout == "csv-bom-crlf" else "\n"
    writer = csv.writer(stream, delimiter=delimiter, lineterminator=newline)
    writer.writerow(["Group", "Amount", "Notes"])
    positions = []
    physical = 2
    for index, (group, amount, note) in enumerate(rows):
        if layout == "csv-multiline" and index == 1:
            note = "first line\nsecond line"
        if layout != "csv-comma" and index in (2, 4):
            writer.writerow(("", "", ""))
            physical += 1
        positions.append(physical)
        writer.writerow((group, amount, note))
        physical += 1 + note.count("\n")
    encoding = "utf-8-sig" if layout == "csv-bom-crlf" else "utf-8"
    return "test.csv", None, stream.getvalue().encode(encoding), positions


def _expected_fraction(indices, aggregation: str) -> Fraction:
    """Compute exact rational ground truth independent of the production ledger."""
    if aggregation == "count":
        return Fraction(len(indices))
    cents = sum(AMOUNTS[i] for i in indices)
    return Fraction(round(Fraction(cents, len(indices))) if aggregation == "mean" else cents, 100)


@pytest.mark.parametrize("language", list(GROUPS))
@pytest.mark.parametrize("layout", LAYOUTS)
@pytest.mark.parametrize("style", ("plain", "en", "tr"))
@pytest.mark.parametrize("aggregation", ("sum", "mean", "count"))
def test_225_case_multilingual_ledger_matrix(language: str, layout: str, style: str, aggregation: str):
    """Verify exact totals, weighted means, counts, and physical row provenance across 225 combinations."""
    groups = GROUPS[language]
    filename, sheet, data, rows = _build_matrix_source(layout, groups, style)
    is_count = aggregation == "count"
    result = calculate_request(data, {
        "sourceId": "file-0",
        "fileName": filename,
        "selection": {
            "sheet": sheet,
            "valueColumn": None if is_count else 1,
            "groupColumn": 0,
            "aggregation": aggregation,
            "numberFormat": style,
            "unit": "count" if is_count else "EUR",
        },
    })
    assert result["scope"]["rows"] == len(rows)
    assert result["scope"]["sheet"] == sheet
    indices = {"aggregate": range(5), groups[0]: (0, 1), groups[1]: (2, 3, 4)}
    for metric in result["metrics"][1:]:
        label = "aggregate" if metric["id"] == "aggregate" else metric["label"]
        expected_indices = indices.pop(label)
        assert Fraction(str(metric["value"])) == _expected_fraction(expected_indices, aggregation), label
        evidence_rows = []
        for anchor in metric["evidence"]:
            locator = anchor["locator"]
            assert locator.get("sheet") == sheet
            evidence_rows.extend(range(locator["rowStart"], locator["rowEnd"] + 1))
        assert evidence_rows == [rows[i] for i in expected_indices]
    assert not indices


def test_unicode_digits_negative_zero_and_unicode_minus(tmp_path):
    """Unicode decimal digits add deterministically without -0.0; U+2212 minus is explicitly rejected."""
    csv_path = tmp_path / "unicode.csv"
    csv_path.write_text("Group,Amount\nA,١٢٣.٤٥\nA,-١٢٣.٤٥\n", encoding="utf8")
    result = analyze_table(extract_document(csv_path), {
        "sheet": None, "valueColumn": 1, "groupColumn": 0,
        "aggregation": "sum", "numberFormat": "plain", "unit": "USD",
    })
    agg = result["metrics"][1]["value"]
    assert agg == 0.0
    assert math.copysign(1.0, agg) == 1.0

    minus_path = tmp_path / "unicode-minus.csv"
    minus_path.write_text("Group,Amount\nA,\u221210.00\n", encoding="utf8")
    with pytest.raises(CalculationError, match="invalid-number-format"):
        analyze_table(extract_document(minus_path), {
            "sheet": None, "valueColumn": 1, "groupColumn": 0,
            "aggregation": "sum", "numberFormat": "plain", "unit": "USD",
        })


def test_numeric_group_labels_and_stable_tie_ordering(tmp_path):
    """Digit-like group labels remain verbatim strings and tied groups sort deterministically by label."""
    csv_path = tmp_path / "ties.csv"
    csv_path.write_text("Code,Amount\n2026-Q2,50\n001,50\n2026-Q1,50\n", encoding="utf8")
    result = analyze_table(extract_document(csv_path), {
        "sheet": None, "valueColumn": 1, "groupColumn": 0,
        "aggregation": "sum", "numberFormat": "plain", "unit": "number",
    })
    assert [p["label"] for p in result["points"]] == ["001", "2026-Q1", "2026-Q2"]


def test_xlsx_blank_first_column_hidden_sheet_and_unicode_lookalike_sheets(tmp_path):
    """Preserve physical column offsets, isolate hidden/out-of-scope sheets, and keep distinct Unicode sheet names."""
    book = Workbook()
    hidden = book.active
    hidden.title = "Hidden"
    hidden.sheet_state = "hidden"
    hidden.append(["Group", "Amount"])
    hidden.append(["Secret", 99999])

    latin_a = book.create_sheet("Sheet A")
    # Column A intentionally empty; header starts at B1, measure at E1.
    latin_a.cell(1, 2, "Group")
    latin_a.cell(1, 5, "RemoteAmount")
    latin_a.cell(2, 2, "North")
    latin_a.cell(2, 5, 30)
    latin_a.cell(5, 2, "South")
    latin_a.cell(5, 5, 70)

    # Cyrillic 'А' (U+0410) visually matches Latin 'A' but must remain distinct.
    cyrillic_a = book.create_sheet("Sheet \u0410")
    cyrillic_a.append(["Group", "RemoteAmount"])
    cyrillic_a.append(["Other", 8888])

    path = tmp_path / "sparse-sheets.xlsx"
    book.save(path)
    extracted = extract_document(path)
    sheet_chunks = [c for c in extracted["chunks"] if c["locator"].get("sheet") == "Sheet A"]
    assert len(sheet_chunks) == 1
    cols = sheet_chunks[0]["table"]["columns"]
    group_col = cols.index("Group")
    measure_col = cols.index("RemoteAmount")

    result = analyze_table(extracted, {
        "sheet": "Sheet A", "valueColumn": measure_col, "groupColumn": group_col,
        "aggregation": "sum", "numberFormat": "plain", "unit": "USD",
    })
    assert result["metrics"][1]["value"] == 100.0
    assert result["scope"]["rows"] == 2
    assert result["scope"]["emptyRows"] == 2
    evidence_rows = [
        r for anchor in result["metrics"][1]["evidence"]
        for r in range(anchor["locator"]["rowStart"], anchor["locator"]["rowEnd"] + 1)
    ]
    assert evidence_rows == [2, 5]


def test_corrupt_xlsx_raises_safe_extraction_error(tmp_path):
    """Corrupt ZIP/XLSX payloads fail with a stable error code and never leak raw internals."""
    bad = tmp_path / "corrupt.xlsx"
    bad.write_bytes(b"not-a-valid-zip-workbook")
    with pytest.raises(ExtractionError):
        extract_document(bad)
