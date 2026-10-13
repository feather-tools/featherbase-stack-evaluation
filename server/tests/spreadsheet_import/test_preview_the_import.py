import pytest
from django.core import signing

from tests import files


@pytest.mark.scenario("Everything fits")
def test_everything_fits(upload):
    r = upload("suppliers.xlsx", files.xlsx({"Suppliers": files.suppliers(40)}))
    preview = r["preview"]
    assert preview["counts"] == "40 will be added"
    assert preview["button"] == "Import 40 rows"
    assert preview["groups"] == []


@pytest.mark.technical("the preview carries a signed snapshot of its counts and the rows it sends to fix")
def test_the_preview_is_signed(upload, review):
    rows = files.suppliers(10)
    rows[3][2] = "n/a"
    r = upload("suppliers.xlsx", files.xlsx({"Suppliers": rows}))
    snapshot = signing.loads(r["preview"]["snapshot"], salt="featherbase.import.preview")
    assert snapshot["upload"] == r["upload_id"]
    assert snapshot["counts"] == {"added": 9, "updated": 0, "unchanged": 0, "to_fix": 1}
    assert snapshot["fix_rows"] == [4]
    # A different choice gives a different choices hash.
    r2 = review(r["upload_id"], {"columns": [{"position": 3, "type": "text"}]})
    snapshot2 = signing.loads(r2["preview"]["snapshot"], salt="featherbase.import.preview")
    assert snapshot2["choices"] != snapshot["choices"]
    assert snapshot2["counts"]["to_fix"] == 0
