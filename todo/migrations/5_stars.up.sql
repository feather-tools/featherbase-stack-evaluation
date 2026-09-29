-- Change 06: a person's starred projects, shown as tabs in the order starred.
-- One star per person per project; deleting a project (or person) removes
-- its stars. Nothing existing changes.
CREATE TABLE stars (
    user_id BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    project_id BIGINT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    starred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, project_id)
);

CREATE INDEX stars_project_id_idx ON stars (project_id);
