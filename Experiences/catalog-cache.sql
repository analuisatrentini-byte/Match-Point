-- Run once via a direct PostgreSQL connection before enabling the cache.
-- Only public provider snapshots belong here. No cards or edit tokens.
CREATE TABLE IF NOT EXISTS matchpoint_catalog_cache (
    cache_key TEXT PRIMARY KEY
        CHECK (length(cache_key) <= 180 AND cache_key ~ '^v[0-9]+:[0-9]{4}:[A-Za-z0-9:_-]+$'),
    requested_at_ms BIGINT NOT NULL CHECK (requested_at_ms BETWEEN 0 AND 9007199254740991),
    partial BOOLEAN NOT NULL,
    stale BOOLEAN NOT NULL,
    payload JSONB NOT NULL
        CHECK (jsonb_typeof(payload) = 'object' AND payload ? 'items'
               AND jsonb_typeof(payload->'items') = 'array')
);
