CREATE TABLE projects (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title TEXT NOT NULL,
    created_by BIGINT REFERENCES users (id),
    -- Idempotency key of the request that created it; a retry finds it here.
    create_key TEXT UNIQUE
);

-- Existing todos start without a project, at version 1.
ALTER TABLE todos
    ADD COLUMN project_id BIGINT REFERENCES projects (id) ON DELETE RESTRICT,
    ADD COLUMN version INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN create_key TEXT UNIQUE,
    -- Idempotency key of the last change, so a retried change isn't a conflict.
    ADD COLUMN change_key TEXT;

CREATE INDEX todos_project_id_idx ON todos (project_id);
