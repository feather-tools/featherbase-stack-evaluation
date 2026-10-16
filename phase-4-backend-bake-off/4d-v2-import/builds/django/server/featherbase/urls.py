from django.urls import path, re_path

from featherbase.api import api
from featherbase.spa import spa

urlpatterns = [
    path("api/", api.urls),
    re_path(r"^(?!api/|static/).*$", spa),
]
