"""Who is looking, and with which settings (design §4).

Every module takes a Viewer, never the request. Profile settings win; then
the browser's (sent as headers by the web app); then UTC, day/month and no
country. Stored values are validated on read too, so a bad value falls back
instead of breaking a review.
"""

from __future__ import annotations

from dataclasses import dataclass
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError, available_timezones

import phonenumbers

DAY_MONTH = "day/month"
MONTH_DAY = "month/day"
_MONTH_FIRST_REGIONS = {"US", "PH", "FM", "MH", "PW", "BZ"}


@dataclass(frozen=True)
class Viewer:
    time_zone: str = "UTC"
    date_order: str = DAY_MONTH
    country: str = ""  # ISO region, or "" when unknown

    @property
    def zone(self) -> ZoneInfo:
        return ZoneInfo(self.time_zone)


def valid_time_zone(name: str | None) -> str | None:
    if not name or name not in available_timezones():
        return None
    try:
        ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        return None
    return name


def valid_country(code: str | None) -> str | None:
    code = (code or "").upper()
    return code if code in phonenumbers.SUPPORTED_REGIONS else None


def _region_of(locale: str | None) -> str | None:
    if not locale:
        return None
    parts = locale.replace("_", "-").split("-")
    for part in parts[1:]:
        if len(part) == 2 and part.isalpha():
            return valid_country(part)
    return None


def make_viewer(
    *,
    profile_time_zone: str = "",
    profile_date_order: str = "",
    profile_country: str = "",
    browser_time_zone: str | None = None,
    browser_locale: str | None = None,
) -> Viewer:
    region = _region_of(browser_locale)
    time_zone = valid_time_zone(profile_time_zone) or valid_time_zone(browser_time_zone) or "UTC"
    if profile_date_order in (DAY_MONTH, MONTH_DAY):
        date_order = profile_date_order
    elif region:
        date_order = MONTH_DAY if region in _MONTH_FIRST_REGIONS else DAY_MONTH
    else:
        date_order = DAY_MONTH
    country = valid_country(profile_country) or region or ""
    return Viewer(time_zone=time_zone, date_order=date_order, country=country)


def viewer(request) -> Viewer:
    user = request.user
    return make_viewer(
        profile_time_zone=getattr(user, "time_zone", ""),
        profile_date_order=getattr(user, "date_order", ""),
        profile_country=getattr(user, "country", ""),
        browser_time_zone=request.headers.get("X-Time-Zone"),
        browser_locale=request.headers.get("X-Locale"),
    )


def zone_name(time_zone: str) -> str:
    """A time zone's English name, such as "India Standard Time"; "UTC" for UTC.

    Babel's own get_timezone_name misses zones CLDR knows under an older
    name (Asia/Kolkata is Asia/Calcutta there), so the metazone is looked up
    through the aliases.
    """
    if time_zone in ("UTC", "Etc/UTC", "Etc/GMT"):
        return "UTC"
    from babel import Locale
    from babel.core import get_global

    meta = get_global("meta_zones")
    aliases = get_global("zone_aliases")
    old_names = {new: old for old, new in aliases.items()}
    metazone = meta.get(time_zone) or meta.get(old_names.get(time_zone, ""))
    names = Locale.parse("en").meta_zones.get(metazone) if metazone else None
    if names and "long" in names:
        long = names["long"]
        for variant in ("standard", "generic"):
            if variant in long:
                return long[variant]
    return time_zone
