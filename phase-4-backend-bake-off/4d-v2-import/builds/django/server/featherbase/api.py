"""The one NinjaAPI. Every operation needs a signed-in session unless it
says auth=None (design §3)."""

from ninja import NinjaAPI
from ninja.security import django_auth

from featherbase import errors

api = NinjaAPI(title="Featherbase", version="2", auth=django_auth, urls_namespace="api")
errors.install(api)

from accounts.api import router as auth_router  # noqa: E402

api.add_router("/auth", auth_router)

from imports.api import router as imports_router  # noqa: E402

api.add_router("", imports_router)

from tables.api import router as tables_router  # noqa: E402

api.add_router("", tables_router)

from rows_to_fix.api import router as rows_to_fix_router  # noqa: E402

api.add_router("", rows_to_fix_router)
