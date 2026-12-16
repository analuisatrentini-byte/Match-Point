-- Apply to an isolated development branch first, then to production only when
-- the owner explicitly deploys. Use a direct connection for migrations; use
-- the provider's pooled connection for normal application traffic when suitable.
CREATE TABLE IF NOT EXISTS matchpoint_experience_cards (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('bingo', 'wrapped')),
    data JSONB NOT NULL,
    token_hash TEXT NOT NULL,
    locked BOOLEAN NOT NULL DEFAULT FALSE,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
