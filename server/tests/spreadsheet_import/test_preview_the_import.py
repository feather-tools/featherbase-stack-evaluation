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


@pytest.mark.technical("until Rows to fix exists (slice 4), rows that don't fit block Import instead of being dropped")
def test_rows_that_dont_fit_block_import_until_rows_to_fix(upload, client_for, siraj):
    import json

    from imports.models import Import

    rows = files.suppliers(40)
    rows[17][2] = "n/a"
    rows[31][2] = "n/a"
    r = upload("misfit.xlsx", files.xlsx({"Suppliers": rows}))
    assert r["blocked"] == "2 rows don't fit yet; fix them in the file first."
    body = {"choices": {}, "snapshot": r["preview"]["snapshot"]}
    started = client_for(siraj).post(f"/api/uploads/{r['upload_id']}/import", json.dumps(body),
                                     content_type="application/json")
    assert started.status_code == 409
    assert started.json() == {"message": "2 rows don't fit yet; fix them in the file first."}
    assert not Import.objects.exists()

    one = files.suppliers(20)
    one[2][2] = "n/a"
    r = upload("misfit.xlsx", files.xlsx({"Suppliers": one}))
    assert r["blocked"] == "1 row doesn't fit yet; fix it in the file first."
