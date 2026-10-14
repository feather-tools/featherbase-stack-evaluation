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

STALE = "The preview is out of date; check the preview again."


def require_rights(dest: destination.Destination, user) -> None:
    """Refuse what the choices would do that the user can't do by hand.
    Used by start, and again by the job before it saves anything."""
    problem = destination.rights_problem(dest, user)
    if problem:
        raise Denied(problem)


def blocked(planned: _plan.Plan, dest: destination.Destination, user) -> str | None:
    """Why Import can't be pressed with these choices, if it can't. The one
    rule, shown on the review and refused by start."""
    return (planned.over_limit or destination.rights_problem(dest, user) or destination.name_problem(dest)
            or _not_kept_yet(planned))


def _not_kept_yet(planned: _plan.Plan) -> str | None:
    """Until Rows to fix exists (slice 4), rows that don't fit would be
    lost, so they block Import instead (VERIFY-1 D1)."""
    n = planned.preview.to_fix
    if n == 0:
        return None
    if n == 1:
        return "1 row doesn't fit yet; fix it in the file first."
    return f"{n:,} rows don't fit yet; fix them in the file first."


def destination_of(upload, choices: Choices, user, planned: _plan.Plan) -> destination.Destination:
    return destination.choose(
        file_name=upload.name, started_from=upload.started_from, user=user,
        new_name=choices.new_table_name, module_id=choices.module_id,
        headers=[c.header for c in planned.columns], kind=choices.destination, table_id=choices.table_id,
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
    planned = _plan.plan(spreadsheet.open_upload(upload), str(upload.id), choices, viewer,
                         links=_plan.link_lookups(choices, user))
    dest = destination_of(upload, choices, user, planned)
    if dest.kind == "new":
        require_rights(dest, user)
    reason = blocked(planned, dest, user)
    if reason:
        raise Refused(reason)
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
            key_column_position=planned.key_column,
            display_column_position=planned.display_column,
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
        ImportColumn.objects.bulk_create([_import_column(imp, c, planned) for c in planned.columns])
        from imports.import_job import queue

        queue(imp)
    return imp


def _import_column(imp: Import, c: ColumnPlan, planned: _plan.Plan) -> ImportColumn:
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
        percent_reading=c.reading.percent_reading, kept_as_written=kept, options=list(c.spec.options),
        required=c.required or c.key, unique=c.unique, key=c.key, display_column=c.position == planned.display_column,
        link_to_id=c.spec.link_to,
    )


def run_again(imp: Import, user) -> Import:
    """Run an interrupted import again from its stored file, with the same
    choices (design §7.4). Checked as start checks, then queued once: only
    the request that moves the line from interrupted to queued defers a job."""
    from imports import history
    from imports.import_job import queue
    from imports.models import Status

    if not history.can_run_again(imp, user):
        raise Denied("You can't run this import again.")
    dest = destination.Destination("new", imp.table_name, imp.module, None)
    require_rights(dest, imp.created_by)
    with transaction.atomic():
        moved = Import.objects.filter(pk=imp.pk, status=Status.INTERRUPTED).update(
            status=Status.QUEUED, stopped_because="", taken_by_table=None, done_rows=0
        )
        if moved:
            queue(imp)
    imp.refresh_from_db()
    return imp
