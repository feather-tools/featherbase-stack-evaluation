from django.apps import AppConfig


class RowsToFixConfig(AppConfig):
    name = "rows_to_fix"

    def ready(self):
        # Waiting rows are checked again after a save that touches their key
        # values: an explicit registration, not a signal (design §2.6).
        from rows_to_fix.service import recheck_touched
        from tables import records

        records.on_saved(recheck_touched)
