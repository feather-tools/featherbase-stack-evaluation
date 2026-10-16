from django.core.management.base import BaseCommand, CommandError

from accounts.models import User


class Command(BaseCommand):
    help = "Add a user who can sign in (there is no sign-up screen)."

    def add_arguments(self, parser):
        parser.add_argument("username")
        parser.add_argument("--name", required=True, help="the name shown in the app")
        parser.add_argument("--password", required=True)
        parser.add_argument("--admin", action="store_true")

    def handle(self, username, name, password, admin, **options):
        if User.objects.filter(username=username).exists():
            raise CommandError(f"{username} already exists.")
        User.objects.create_user(
            username=username, password=password, first_name=name, is_superuser=admin, is_staff=admin
        )
        self.stdout.write(f"Added {username}.")
