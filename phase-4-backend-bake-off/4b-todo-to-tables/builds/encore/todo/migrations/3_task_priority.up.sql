-- Existing todos become normal; nothing else about them changes.
ALTER TABLE todos
    ADD COLUMN priority TEXT NOT NULL DEFAULT 'normal'
        CONSTRAINT todos_priority_check CHECK (priority IN ('low', 'normal', 'high'));
