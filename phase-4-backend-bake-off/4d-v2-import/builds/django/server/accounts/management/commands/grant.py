"""Give someone rights on a table: manage.py grant sam "Products" Viewer.

Presets: Viewer, Editor, Owner; or rights joined by commas (view,add,edit,
change_columns,own). There is no rights screen yet; this is for trying
things out (README, Try it) and the browser tests."""

from django.core.management.base import BaseCommand, CommandError

from accounts.models import User
from tables.models import Table


class Command(BaseCommand):
    help = "Give a user a preset or rights on a table."

    def add_arguments(self, parser):
        parser.add_argument("username")
        parser.add_argument("table")
        parser.add_argument("rights")

    def handle(self, username, table, rights: str, **options):
        from tables import rights as r

        user = User.objects.filter(username=username).first()
        found = Table.objects.filter(name=table, trashed_at__isnull=True).first()
        if user is None or found is None:
            raise CommandError("No such user or table.")
        given = rights if rights in r.PRESETS else {x.strip() for x in rights.split(",")}
        r.grant(user, found, given)
        self.stdout.write(f"{username} now holds {rights} on {table}.")
