"""Rows to fix at the size of one large import (VERIFY-2 D16)."""

import json
import time
import tracemalloc

import pytest

from rows_to_fix.models import RowToFix
from tests.rows_to_fix.conftest import COMMITTED, listing, records

pytestmark = COMMITTED
WAITING = 20_000


def peak_rss() -> int:
    """The process's peak resident size, in bytes (macOS reports bytes, Linux KiB)."""
    import resource
    import sys

    peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return peak if sys.platform == "darwin" else peak * 1024


def blank_names(n):
    """n rows with a blank required Name, then one that fits."""
    return [["Name", "Code"]] + [[None, f"C{i}"] for i in range(n)] + [["Fits", "C-last"]]


@pytest.mark.technical("tens of thousands of waiting rows: the list answers in under 1 s; Fill all saves them all in time")
def test_twenty_thousand_waiting_rows(imported):
    client, imp, table = imported(blank_names(WAITING), {"columns": [{"position": 1, "required": True}]})
    assert imp.sent_to_fix == WAITING

    tracemalloc.start()
    started = time.perf_counter()
    page = listing(client, table)
    took = time.perf_counter() - started
    _, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    print(f"list of {WAITING:,} waiting rows: {took:.2f} s, peak {peak / 1e6:.0f} MB")
    assert (page["total"], page["open_count"], len(page["rows"])) == (WAITING, WAITING, 100)
    assert took < 1.0, f"the list took {took:.2f} s"
    assert peak < 50e6, f"the list used {peak / 1e6:.0f} MB"
    fill = next(f for f in page["fixes"] if f["kind"] == "fill")
    assert fill["rows"] == WAITING

    # Timed without tracemalloc, which slows Python several times; memory as
    # the growth of the process's peak resident size.
    rss_before = peak_rss()
    started = time.perf_counter()
    r = client.post(f"/api/tables/{table.id}/rows-to-fix/group-fix", json.dumps({"fix": fill["id"], "value": "Unknown"}),
                    content_type="application/json")
    took = time.perf_counter() - started
    grew = peak_rss() - rss_before
    print(f"Fill all of {WAITING:,}: {took:.1f} s, peak resident size grew {grew / 1e6:.0f} MB")
    assert r.status_code == 200, r.content
    assert r.json() == {"saved": WAITING, "still_open": 0}
    assert took < 15, f"Fill all took {took:.1f} s"
    assert grew < 200e6, f"Fill all grew the process by {grew / 1e6:.0f} MB"
    assert records(client, table)["total"] == WAITING + 1
    assert not RowToFix.objects.filter(table=table, status="open").exists()


@pytest.mark.technical("the export of 50,000 waiting rows takes linear time: under 30 s, in one request (D28)")
def test_exporting_fifty_thousand_waiting_rows(imported):
    import io

    import openpyxl

    n = 50_000
    rows = [["Name", "Code"]] + [[None, f"C{i}"] for i in range(n)]  # the most one import holds
    client, imp, table = imported(rows, {"columns": [{"position": 1, "required": True}]})
    assert imp.sent_to_fix == n
    started = time.perf_counter()
    r = client.get(f"/api/tables/{table.id}/rows-to-fix/export")
    body = b"".join(r.streaming_content) if r.streaming else r.content
    took = time.perf_counter() - started
    print(f"export of {n:,} waiting rows: {took:.1f} s, {len(body) / 1e6:.1f} MB")
    assert r.status_code == 200
    sheet = openpyxl.load_workbook(io.BytesIO(body), read_only=True).active
    rows = list(sheet.iter_rows(values_only=True))
    assert len(rows) == n + 1 and rows[1][:2] == (2, "Name: is blank")
    assert took < 30, f"the export took {took:.1f} s"
