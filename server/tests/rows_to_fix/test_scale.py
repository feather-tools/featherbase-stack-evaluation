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
