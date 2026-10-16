"""Django settings for Featherbase.

Values come from the environment, or from server/.env (gitignored) when the
environment doesn't set them.
"""

import hashlib
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent


def _load_env_file(path: Path) -> None:
    """Read KEY=value lines into os.environ, without overriding what is set."""
    if not path.exists():
        return
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip())


_load_env_file(BASE_DIR / ".env")

SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "dev-only-not-secret")
DEBUG = os.environ.get("DJANGO_DEBUG", "0") == "1"
ALLOWED_HOSTS = ["localhost", "127.0.0.1", "[::1]"]

INSTALLED_APPS = [
    "procrastinate.contrib.django",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.staticfiles",
    "ninja",
    "accounts",
    "tables",
    "imports",
    "rows_to_fix",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
]

ROOT_URLCONF = "featherbase.urls"
TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {"context_processors": ["django.template.context_processors.request"]},
    }
]
WSGI_APPLICATION = "featherbase.wsgi.application"


def _test_database_name() -> str:
    """fb2_django_t_<suffix>: one test database per checkout (design §14.1)."""
    suffix = os.environ.get("FB2_TEST_DB_SUFFIX") or hashlib.sha1(
        str(BASE_DIR).encode()
    ).hexdigest()[:8]
    return f"fb2_django_t_{suffix}"


# Web connections fail fast instead of waiting on locks (design §7.3).
_WEB_TIMEOUTS = "-c lock_timeout=3000 -c idle_in_transaction_session_timeout=30000"

_database = {
    "ENGINE": "django.db.backends.postgresql",
    "NAME": os.environ.get("DB_DATABASE", "fb2_django"),
    "USER": os.environ.get("DB_USER", ""),
    "PASSWORD": os.environ.get("DB_PASSWORD", ""),
    "HOST": os.environ.get("DB_HOST", "localhost"),
    "PORT": os.environ.get("DB_PORT", "5432"),
    "OPTIONS": {"options": _WEB_TIMEOUTS},
    "TEST": {"NAME": _test_database_name()},
}

DATABASES = {
    "default": _database,
    # Progress and the import's run lock live outside the import's
    # transaction (design §6, §7.1). CONN_MAX_AGE=0 so a session lock can
    # never outlive the task that took it.
    "progress": {**_database, "CONN_MAX_AGE": 0},
}

AUTH_USER_MODEL = "accounts.User"
AUTHENTICATION_BACKENDS = [
    "django.contrib.auth.backends.ModelBackend",
    "tables.rights.RightsBackend",
]
AUTH_PASSWORD_VALIDATORS = []  # seeded demo users only; no sign-up (V10 L4)

LANGUAGE_CODE = "en-gb"
TIME_ZONE = "UTC"
USE_I18N = False
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "var" / "static"
WEB_DIST = BASE_DIR.parent / "web" / "dist"
STATICFILES_DIRS = [WEB_DIST] if WEB_DIST.exists() else []

MEDIA_ROOT = Path(os.environ.get("FEATHERBASE_MEDIA_ROOT", BASE_DIR / "var" / "media"))
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedStaticFilesStorage"},
}

# Uploads: the file limit is enforced while the file arrives (design §5).
UPLOAD_LIMIT_BYTES = 50 * 1024 * 1024
FILE_UPLOAD_HANDLERS = [
    "imports.upload_limit.LimitedUploadHandler",
    "django.core.files.uploadhandler.MemoryFileUploadHandler",
    "django.core.files.uploadhandler.TemporaryFileUploadHandler",
]

SESSION_COOKIE_HTTPONLY = True
CSRF_COOKIE_HTTPONLY = False  # the SPA reads it to send X-CSRFToken

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

PROCRASTINATE_ON_APP_READY = "imports.jobs.on_app_ready"

# Liveness (design §7.3). A worker whose heartbeat is older than this is
# dead or frozen (Procrastinate's own stalled-worker time); an import with no
# progress for this long while its run lock is held is stalled.
FEATHERBASE_STALLED_WORKER_SECONDS = 30
FEATHERBASE_STALL_SECONDS = 300

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {"console": {"class": "logging.StreamHandler"}},
    "root": {"handlers": ["console"], "level": "WARNING"},
    "loggers": {"featherbase": {"level": "INFO"}},
}
WHITENOISE_USE_FINDERS = True  # serve web/dist without collectstatic in local runs

# The Vite dev server proxies /api here, so the browser's Origin is the dev
# server's; scripts/dev.py passes it in.
CSRF_TRUSTED_ORIGINS = [o for o in os.environ.get("FEATHERBASE_WEB_ORIGINS", "").split(",") if o]
