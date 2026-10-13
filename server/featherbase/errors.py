"""The one error shape: {"message": "<sentence>"} (design §3).

Modules raise Refused (the spec's sentence for something that can't be done
now), Denied (a right is missing) or NotFound. The API maps them, and
Ninja's own errors, to HTTP statuses with a message body.
"""

from __future__ import annotations

import logging
from typing import Any

from django.http import Http404
from ninja import NinjaAPI, Schema
from ninja.errors import AuthenticationError, HttpError, ValidationError

log = logging.getLogger("featherbase")


class Message(Schema):
    message: str


class Refused(Exception):
    """Something the person asked for can't be done; `message` says why, in the spec's words."""

    status = 409

    def __init__(self, message: str, *, status: int | None = None, **extra: Any):
        super().__init__(message)
        self.message = message
        if status is not None:
            self.status = status
        self.extra = extra


class Denied(Refused):
    status = 403

    def __init__(self, message: str = "You don't have the right to do that."):
        super().__init__(message)


class NotFound(Refused):
    status = 404

    def __init__(self, message: str = "That doesn't exist, or you can't see it."):
        super().__init__(message)


# Responses every operation may give, for the OpenAPI document.
ERRORS = {401: Message, 403: Message, 404: Message, 409: Message, 422: Message}


def install(api: NinjaAPI) -> None:
    @api.exception_handler(Refused)
    def _refused(request, exc: Refused):
        return api.create_response(request, {"message": exc.message, **exc.extra}, status=exc.status)

    @api.exception_handler(AuthenticationError)
    def _signed_out(request, exc):
        return api.create_response(request, {"message": "Sign in to continue."}, status=401)

    @api.exception_handler(ValidationError)
    def _invalid(request, exc: ValidationError):
        first = exc.errors[0] if exc.errors else {}
        where = ".".join(str(p) for p in first.get("loc", []) if p not in ("body", "payload"))
        detail = first.get("msg", "is invalid")
        return api.create_response(
            request, {"message": f"The request isn't valid: {where} {detail}".strip()}, status=422
        )

    @api.exception_handler(Http404)
    def _not_found(request, exc):
        return api.create_response(request, {"message": NotFound().message}, status=404)

    @api.exception_handler(HttpError)
    def _http_error(request, exc: HttpError):
        return api.create_response(request, {"message": str(exc)}, status=exc.status_code)

    @api.exception_handler(Exception)
    def _unexpected(request, exc):
        log.exception("Unexpected error on %s", request.path)
        return api.create_response(request, {"message": "Something went wrong."}, status=500)
