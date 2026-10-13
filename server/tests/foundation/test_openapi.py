import json

import pytest
from openapi_spec_validator import validate

from featherbase.api import api


@pytest.mark.technical("the API's OpenAPI document is valid, and every operation declares its error responses")
def test_the_openapi_document_is_valid():
    # As served: through JSON, as the TypeScript client reads it.
    schema = json.loads(json.dumps(api.get_openapi_schema()))
    validate(schema)
    for path, ops in schema["paths"].items():
        for method, op in ops.items():
            if path.startswith("/api/auth/") and path != "/api/auth/me":
                continue
            assert {"401", "404", "422"} <= set(op["responses"]), f"{method} {path}"
