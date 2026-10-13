"""start: pressing Import (design §6). Checks the snapshot and the rights,
stores every choice and the original file, and queues the job, all in one
transaction."""

from __future__ import annotations

from dataclasses import asdict

from django.core import signing
from django.core.files.base import ContentFile
from django.db import transaction

from accounts.viewer import Viewer
from featherbase.errors import Denied, Refused
from imports import spreadsheet
from imports.models import Destination, Import, ImportColumn, Upload
from imports.pipeline import _plan, _preview, destination
from imports.pipeline._columns import ColumnPlan
from imports.pipeline.choices import Choices
from tables import rights

STALE = "The preview is out of date; check the preview again."


def require_rights(dest: destination.Destination, user) -> None:
    """Refuse what the choices would do that the user can't do by hand.
    Used by start, and again by the job before it saves anything."""
    if dest.kind == "new" and not rights.can(user, "create_tables", dest.module):
        raise Denied(f"You can't create tables in {dest.module.name}.")


def destination_of(upload_name: str, started_from, choices: Choices, user) -> destination.Destination:
    return destination.choose(
        file_name=upload_name, started_from=started_from, user=user,
        new_name=choices.new_table_name, module_id=choices.module_id,
    )


def start(upload: Upload, choices: Choices, snapshot: str, user, viewer: Viewer) -> Import:
    try:
        seen = _preview.unsign(snapshot)
    except signing.BadSignature:
        raise Refused(STALE) from None
    if seen.get("upload") != str(upload.id) or seen.get("choices") != _preview.choices_hash(choices):
        raise Refused(STALE)
    # Read with the settings the preview was made with, not today's.
    viewer = Viewer(**seen["viewer"])
    dest = destination_of(upload.name, upload.started_from, choices, user)
    require_rights(dest, user)
    planned = _plan.plan(spreadsheet.open_upload(upload), str(upload.id), choices, viewer)
    blocked = planned.over_limit or destination.name_problem(dest.name)
    if blocked:
        raise Refused(blocked)
    counts = seen["counts"]
    with transaction.atomic():
        imp = Import(
            destination=Destination.NEW_TABLE,
            module=dest.module,
            table_name=dest.name,
            created_table=True,
            file_name=upload.name,
            sheet=planned.sheet,
            header_row=planned.frame.header_row,
            choices=choices.model_dump(mode="json"),
            viewer=asdict(viewer),
            preview_counts=counts,
            preview_fix_rows=seen["fix_rows"],
            rows_total=len(planned.rows),
            created_by=user,
        )
        imp.save()
        with upload.file.open("rb") as f:
            imp.original_file.save(upload.name, ContentFile(f.read()), save=True)
        ImportColumn.objects.bulk_create([_import_column(imp, c) for c in planned.columns])
        from imports.import_job import queue

        queue(imp)
    return imp


def _import_column(imp: Import, c: ColumnPlan) -> ImportColumn:
    """What was chosen for one file column, as the review resolved it."""
    kept = [name for name, on in (("spaces", c.reading.keep_spaces), ("links", c.reading.keep_links),
                                  ("phone numbers", c.reading.keep_phones),
                                  ("spellings", c.reading.keep_spellings_apart)) if on]
    return ImportColumn(
        source=imp, position=c.position, header=c.header,
        action=ImportColumn.Action.SKIPPED if c.skip else ImportColumn.Action.ADDED,
        name=c.name, type=c.spec.type, decimal_places=c.spec.decimal_places, currency=c.spec.currency,
        date_pattern=c.spec.date_pattern, date_order=c.reading.date_order, time_zone=c.reading.time_zone,
        time_shown_to=c.spec.time_shown_to, phone_country=c.reading.phone_country,
        percent_reading=c.reading.percent_reading, kept_as_written=kept,
    )
