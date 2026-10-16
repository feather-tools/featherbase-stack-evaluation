CREATE TABLE users (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- Trimmed and lower-cased by the app.
    email TEXT NOT NULL UNIQUE,
    -- scrypt, never the password itself.
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
    -- SHA-256 of the cookie's token; the token itself isn't stored.
    token_hash TEXT PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL
);

-- Todos from before accounts keep NULL: no creator, no last changer.
ALTER TABLE todos
    ADD COLUMN created_by BIGINT REFERENCES users (id),
    ADD COLUMN updated_by BIGINT REFERENCES users (id);
