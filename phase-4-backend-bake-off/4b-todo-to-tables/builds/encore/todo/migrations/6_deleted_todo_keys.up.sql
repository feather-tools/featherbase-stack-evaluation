-- A todo's add key outlives the todo: resending an add whose todo was
-- deleted is recognised and refused, instead of making the todo again.
-- (Keys of todos deleted before this migration are not known.)
CREATE TABLE deleted_todo_keys (
    create_key TEXT PRIMARY KEY,
    deleted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
