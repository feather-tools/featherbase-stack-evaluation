"""Sign-in, sign-out and who I am."""

from django.contrib.auth import authenticate, login, logout
from django.middleware.csrf import get_token
from ninja import Router, Schema, Status
from ninja.utils import check_csrf

from featherbase.errors import ERRORS, Message, Refused

router = Router(tags=["auth"])


class SignIn(Schema):
    username: str
    password: str


class Me(Schema):
    id: int
    username: str
    name: str
    is_admin: bool
    time_zone: str
    date_order: str
    country: str


def _require_csrf(request) -> None:
    """auth=None operations get no CSRF check from Ninja; these two need one."""
    if check_csrf(request) is not None:
        raise Refused("The page is out of date; reload it and try again.", status=403)


def _me(user) -> Me:
    return Me(
        id=user.id,
        username=user.username,
        name=user.display_name,
        is_admin=user.is_superuser,
        time_zone=user.time_zone,
        date_order=user.date_order,
        country=user.country,
    )


@router.get("/csrf", auth=None, response={204: None})
def csrf(request):
    """Sets the csrftoken cookie the web app sends back as X-CSRFToken."""
    get_token(request)
    return Status(204, None)


@router.post("/sign-in", auth=None, response={200: Me, 401: Message, 403: Message, 422: Message})
def sign_in(request, payload: SignIn):
    _require_csrf(request)
    user = authenticate(request, username=payload.username, password=payload.password)
    if user is None:
        raise Refused("That username and password don't match.", status=401)
    login(request, user)
    return _me(user)


@router.post("/sign-out", auth=None, response={204: None, 403: Message})
def sign_out(request):
    _require_csrf(request)
    logout(request)
    return Status(204, None)


@router.get("/me", response={200: Me, **ERRORS})
def me(request):
    return _me(request.user)
