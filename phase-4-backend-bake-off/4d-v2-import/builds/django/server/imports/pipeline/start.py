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
from imports.pipeline import _plan, _preview, _target, destination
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
    if planned.target is not None:
        adds = any(c.adds and not c.skip for c in planned.columns)
        return planned.over_limit or _target.rights_problem(planned.target, adds)
    return planned.over_limit or destination.rights_problem(dest, user) or destination.name_problem(dest)


def mapped_columns(planned: _plan.Plan) -> list[list]:
    """[[column id, name]]: the existing columns file columns go into."""
    if planned.target is None:
        return []
    return [[c.maps_to, planned.target.column(c.maps_to).name] for c in planned.columns
            if c.maps_to and not c.skip and planned.target.column(c.maps_to) is not None]


def resolved_choices(planned: _plan.Plan, dest: destination.Destination) -> dict:
    """Every default the review resolved: where the rows go, the mode, the
    match column and each file column's mapping. Signed into the snapshot,
    so Start imports exactly what was previewed and never chooses again
    (VERIFY-3 D24, D25)."""
    out: dict = {"destination": dest.kind, "module_id": dest.module.id, "table_name": dest.name}
    if dest.kind == "new":
        out["new_table_name"] = dest.name
        return out
    target = planned.target
    out.update(table_id=dest.table.id, mode=target.mode,
               match_column=target.match_column.id if target.match_column else None)
    out["columns"] = [{"position": c.position, "skip": True} if c.skip
                      else {"position": c.position, "maps_to": c.maps_to, "skip": False} if c.maps_to
                      else {"position": c.position, "add": True, "skip": False}
                      for c in planned.columns]
    return out


def with_resolved(choices: Choices, resolved: dict) -> Choices:
    """The choices as the review resolved them: what Start, the job and Run
    again use."""
    data = choices.model_dump(mode="json")
    columns = {c["position"]: c for c in data["columns"]}
    for c in resolved.get("columns", []):
        columns[c["position"]] = {**columns.get(c["position"], {}), **c}
    data.update({k: v for k, v in resolved.items() if k not in ("columns", "table_name")})
    data["columns"] = [columns[p] for p in sorted(columns)]
    return Choices(**data)


def gone(table, mapped: list[list]) -> str | None:
    """A mapped column removed since: "Notes no longer exists in Products; start a new import."."""
    there = set(table.columns.values_list("id", flat=True))
    missing = [name for column_id, name in mapped if column_id not in there]
    return f"{missing[0]} no longer exists in {table.name}; start a new import." if missing else None


def still_possible(imp: Import) -> str | None:
    """What stops an import from running again now (Run again, item 27): a
    removed table, a mapped column gone, or a right its importer lost. The
    same checks as start and the job, made at once, before anything queues."""
    from tables.models import Table

    choices = Choices(**imp.choices)
    if imp.destination == Destination.NEW_TABLE:
        dest = destination.Destination("new", imp.table_name, imp.module, None)
        return destination.rights_problem(dest, imp.created_by)
    table = Table.objects.filter(pk=imp.table_id, trashed_at__isnull=True).first()
    if table is None:
        return f"{imp.table_name} has been removed; start a new import."
    mapped = [[c.column_id, c.name] for c in imp.columns.filter(action=ImportColumn.Action.MAPPED)]
    if any(column_id is None for column_id, _ in mapped):
        name = next(n for column_id, n in mapped if column_id is None)
        return f"{name} no longer exists in {table.name}; start a new import."
    target = _target.target_for(table, choices, imp.created_by)
    return _target.rights_problem(target, any(c.add and not c.skip for c in choices.columns))


def prepare(upload, choices: Choices, user, viewer: Viewer, *, previewed: bool = False):
    """The file, where its rows go, and the plan: the same for the review and
    for pressing Import. Returns (plan, destination). previewed: the choices
    are the review's resolved ones, so an existing table is taken as it is,
    whatever rights remain (they are checked after, with their sentences)."""
    workbook = spreadsheet.open_upload(upload)
    dest = destination.choose(
        file_name=upload.name, started_from=upload.started_from, user=user,
        new_name=choices.new_table_name, module_id=choices.module_id,
        headers=_plan.headers(workbook, choices), kind=choices.destination, table_id=choices.table_id,
        any_table=previewed,
    )
    target = _target.target_for(dest.table, choices, user) if dest.kind == "existing" else None
    planned = _plan.plan(workbook, str(upload.id), choices, viewer, links=_plan.link_lookups(choices, user),
                         target=target)
    return planned, dest


def start(upload: Upload, choices: Choices, snapshot: str, user, viewer: Viewer, typed_count: int | None = None) -> Import:
    try:
        seen = _preview.unsign(snapshot)
    except signing.BadSignature:
        raise Refused(STALE) from None
    if seen.get("upload") != str(upload.id) or seen.get("choices") != _preview.choices_hash(choices):
        raise Refused(STALE)
    # Read with the settings the preview was made with, not today's, and
    # import where the preview said, with the mode it showed.
    viewer = Viewer(**seen["viewer"])
    resolved = seen.get("resolved")
    if not resolved:
        raise Refused(STALE)
    if resolved["destination"] == "existing":
        from tables.models import Table

        if not Table.objects.filter(pk=resolved["table_id"], trashed_at__isnull=True).exists():
            raise Refused(f"{resolved['table_name']} has been removed; start a new import.")
    choices = with_resolved(choices, resolved)
    planned, dest = prepare(upload, choices, user, viewer, previewed=True)
    if dest.kind == "existing" and (missing := gone(dest.table, seen.get("mapped", []))):
        raise Refused(missing)
    if dest.kind == "new":
        require_rights(dest, user)
    reason = blocked(planned, dest, user)
    if reason:
        raise Refused(reason, status=403 if reason.startswith("You can't") else 409)
    counts = seen["counts"]
    to_type = counts.get("updated", 0) if counts.get("updated", 0) > _preview.TYPE_ABOVE else None
    if to_type is not None and typed_count != to_type:
        raise Refused(f"Type {to_type} to import these rows.")
    target = planned.target
    with transaction.atomic():
        imp = Import(
            destination=Destination.EXISTING_TABLE if target else Destination.NEW_TABLE,
            table=target.table if target else None,
            mode=target.mode if target else "add",
            match_column=target.match_column if target else None,
            module=dest.module,
            table_name=dest.name,
            created_table=target is None,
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
    action = (ImportColumn.Action.SKIPPED if c.skip else ImportColumn.Action.MAPPED if c.maps_to
              else ImportColumn.Action.ADDED)
    return ImportColumn(
        source=imp, position=c.position, header=c.header, action=action,
        column_id=c.maps_to if c.maps_to and not c.skip else None,
        name=(planned.target.column(c.maps_to).name if c.maps_to and planned.target and planned.target.column(c.maps_to)
              else c.name), type=c.spec.type, decimal_places=c.spec.decimal_places, currency=c.spec.currency,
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
    if problem := still_possible(imp):
        raise Refused(problem)
    with transaction.atomic():
        moved = Import.objects.filter(pk=imp.pk, status=Status.INTERRUPTED).update(
            status=Status.QUEUED, stopped_because="", taken_by_table=None, done_rows=0
        )
        if moved:
            queue(imp)
    imp.refresh_from_db()
    return imp
