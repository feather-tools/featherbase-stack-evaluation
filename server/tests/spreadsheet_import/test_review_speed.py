import datetime as dt
import time

import pytest

from tests import files


def _big(rows: int):
    out = [["Name", "Code", "Rating", "Active", "Since", "City", "Price", "Notes", "Qty", "Email"]]
    for i in range(rows):
        out.append([
            f"Supplier {i}", f"SUP-{i:06}", i % 5, "Yes" if i % 2 else "No",
            dt.datetime(2020, 1, 1) + dt.timedelta(days=i % 900), ["Chennai", "Pune", "Delhi"][i % 3],
            files.Fmt(100 + i % 50, '"₹"#,##0.00'), f"note {i}", i % 17, f"s{i}@acme.in",
        ])
    return out


@pytest.mark.technical("a 50,000 × 10 review answers in under 2 s after one column's change")
def test_a_large_review_is_fast(upload, review):
    r = upload("big.xlsx", files.xlsx({"S": _big(50_000)}))
    assert r["data_rows"] == 50_000
    review(r["upload_id"], {})  # warm, as the wizard's first review
    started = time.perf_counter()
    r2 = review(r["upload_id"], {"columns": [{"position": 3, "type": "text"}]})
    elapsed = time.perf_counter() - started
    assert next(c for c in r2["columns"] if c["position"] == 3)["type"] == "text"
    print(f"review after one change: {elapsed:.2f} s")
    assert elapsed < 2.0, f"review took {elapsed:.2f} s"
