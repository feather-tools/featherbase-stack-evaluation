"""Serves the built React app for every non-API path (design §15)."""

from django.conf import settings
from django.http import FileResponse, HttpResponse
from django.views.decorators.csrf import ensure_csrf_cookie


@ensure_csrf_cookie
def spa(request, *args, **kwargs):
    index = settings.WEB_DIST / "index.html"
    if not index.exists():
        return HttpResponse(
            "The web app isn't built. Run `pnpm --dir web build`, or use the Vite dev server.",
            status=503,
            content_type="text/plain",
        )
    return FileResponse(open(index, "rb"), content_type="text/html")
