"""Demo users and modules for trying the app (decision V10 L4).

Users (password `featherbase`, or FEATHERBASE_DEMO_PASSWORD):
  siraj  Siraj, the app admin
  asha   Asha, can create tables in Purchasing
  sam    Sam
  ravi   Ravi
Modules: Purchasing, Sales. Running it again changes nothing.
"""

import os

from django.core.management.base import BaseCommand
from django.db import transaction

from accounts.models import User
from tables import rights
from tables.models import Module

USERS = [
    ("siraj", "Siraj", True),
    ("asha", "Asha", False),
    ("sam", "Sam", False),
    ("ravi", "Ravi", False),
]


class Command(BaseCommand):
    help = "Create the demo users and modules."

    @transaction.atomic
    def handle(self, *args, **options):
        password = os.environ.get("FEATHERBASE_DEMO_PASSWORD", "featherbase")
        users = {}
        for username, name, admin in USERS:
            user, created = User.objects.get_or_create(
                username=username, defaults={"first_name": name, "is_superuser": admin, "is_staff": admin}
            )
            if created:
                user.set_password(password)
                user.save()
            users[username] = user
        purchasing, _ = Module.objects.get_or_create(name="Purchasing")
        Module.objects.get_or_create(name="Sales")
        rights.grant(users["asha"], purchasing, "create_tables")
        self.stdout.write("Seeded users siraj, asha, sam, ravi and modules Purchasing, Sales.")
