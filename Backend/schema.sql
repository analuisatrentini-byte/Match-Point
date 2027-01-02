-- Match Time backend schema.
--
-- Applied by `npm run migrate` (see scripts/migrate.js). Idempotent: every
-- statement uses IF NOT EXISTS so re-running is safe.

-- Live "current state" per match. `hash` is the dedup key computed by the
-- ingest layer — see matchSnapshotStore.js#hashSnapshot.
CREATE TABLE IF NOT EXISTS match_snapshots (
    match_key             TEXT PRIMARY KEY,
    tournament_key        TEXT NOT NULL DEFAULT '',
    player1               TEXT NOT NULL DEFAULT '',
    player2               TEXT NOT NULL DEFAULT '',
    player1_key           TEXT NOT NULL DEFAULT '',
    player2_key           TEXT NOT NULL DEFAULT '',
    status                TEXT NOT NULL DEFAULT 'unknown',
    server_name           TEXT NOT NULL DEFAULT '',
    score                 TEXT NOT NULL DEFAULT '',
    game_score            TEXT NOT NULL DEFAULT '',
    point_score           TEXT NOT NULL DEFAULT '',
    set_number            INT,
    break_point           BOOLEAN NOT NULL DEFAULT FALSE,
    favorite_player_keys  TEXT[] NOT NULL DEFAULT '{}',
    hash                  TEXT NOT NULL,
    revision              INT NOT NULL DEFAULT 0,
    captured_at           TIMESTAMPTZ NOT NULL,
    first_seen_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS match_snapshots_status_idx ON match_snapshots (status);
CREATE INDEX IF NOT EXISTS match_snapshots_last_seen_idx ON match_snapshots (last_seen_at DESC);
ALTER TABLE match_snapshots ADD COLUMN IF NOT EXISTS player1_key TEXT NOT NULL DEFAULT '';
ALTER TABLE match_snapshots ADD COLUMN IF NOT EXISTS player2_key TEXT NOT NULL DEFAULT '';

-- Append-only audit trail. `id` is a bigserial so rows keep insertion order
-- even if the wall clock moves; `previous_hash` chains rows for tamper checks.
CREATE TABLE IF NOT EXISTS score_history (
    id             BIGSERIAL PRIMARY KEY,
    match_key      TEXT NOT NULL REFERENCES match_snapshots(match_key) ON DELETE CASCADE,
    revision       INT NOT NULL,
    source         TEXT NOT NULL DEFAULT 'ingest',
    status         TEXT NOT NULL,
    score          TEXT NOT NULL,
    game_score     TEXT NOT NULL,
    point_score    TEXT NOT NULL,
    server_name    TEXT NOT NULL,
    player1_key    TEXT NOT NULL DEFAULT '',
    player2_key    TEXT NOT NULL DEFAULT '',
    set_number     INT,
    break_point    BOOLEAN NOT NULL,
    hash           TEXT NOT NULL,
    previous_hash  TEXT,
    previous_status TEXT,
    captured_at    TIMESTAMPTZ NOT NULL,
    recorded_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS score_history_match_idx ON score_history (match_key, id);
ALTER TABLE score_history ADD COLUMN IF NOT EXISTS player1_key TEXT NOT NULL DEFAULT '';
ALTER TABLE score_history ADD COLUMN IF NOT EXISTS player2_key TEXT NOT NULL DEFAULT '';

-- Device tokens + per-token subscriptions. `subscriptions` is a JSONB array of
-- `{ type, matchKey?, tournamentKey?, playerKey? }` selectors, matching the
-- shape emitted by pushDecisionEngine.recipientsForMatch.
CREATE TABLE IF NOT EXISTS device_registry (
    id                BIGSERIAL PRIMARY KEY,
    device_token      TEXT NOT NULL,
    bundle_identifier TEXT NOT NULL,
    environment       TEXT NOT NULL DEFAULT 'production',
    platform          TEXT NOT NULL DEFAULT 'ios',
    user_record_name  TEXT,
    subscriptions     JSONB NOT NULL DEFAULT '[]'::JSONB,
    active            BOOLEAN NOT NULL DEFAULT TRUE,
    first_seen_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (bundle_identifier, environment, platform, device_token)
);
CREATE INDEX IF NOT EXISTS device_registry_active_idx ON device_registry (active) WHERE active;
CREATE INDEX IF NOT EXISTS device_registry_subscriptions_gin ON device_registry USING GIN (subscriptions jsonb_path_ops);

-- User auth. Email/password users are first-party Match Time accounts; Apple
-- users store only Apple's stable subject identifier. Passwords and recovery
-- codes are scrypt hashes, never plaintext.
CREATE TABLE IF NOT EXISTS auth_users (
    id             TEXT PRIMARY KEY,
    provider       TEXT NOT NULL CHECK (provider IN ('email', 'apple')),
    email          TEXT NOT NULL DEFAULT '',
    username       TEXT NOT NULL,
    display_name   TEXT NOT NULL,
    apple_user_id  TEXT NOT NULL DEFAULT '',
    apple_revoke_token TEXT NOT NULL DEFAULT '',
    password_hash  TEXT NOT NULL DEFAULT '',
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE auth_users ADD COLUMN IF NOT EXISTS apple_revoke_token TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX IF NOT EXISTS auth_users_email_idx ON auth_users (email) WHERE email <> '';
CREATE UNIQUE INDEX IF NOT EXISTS auth_users_username_idx ON auth_users (username);
CREATE UNIQUE INDEX IF NOT EXISTS auth_users_apple_user_id_idx ON auth_users (apple_user_id) WHERE apple_user_id <> '';

CREATE TABLE IF NOT EXISTS auth_sessions (
    token       TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_sessions_user_idx ON auth_sessions (user_id);
CREATE INDEX IF NOT EXISTS auth_sessions_expires_idx ON auth_sessions (expires_at);

CREATE TABLE IF NOT EXISTS auth_recovery_codes (
    user_id     TEXT PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
    code_hash   TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at  TIMESTAMPTZ NOT NULL
);

-- One atomic, independently replaceable provider snapshot per tour.
CREATE TABLE IF NOT EXISTS ranking_snapshots (
    tour TEXT PRIMARY KEY CHECK (tour IN ('ATP', 'WTA')),
    snapshot JSONB,
    row_count INTEGER NOT NULL DEFAULT 0,
    version TEXT,
    last_attempt_at TIMESTAMPTZ,
    accepted_attempt_at TIMESTAMPTZ,
    last_success_at TIMESTAMPTZ,
    last_changed_at TIMESTAMPTZ,
    last_error TEXT
);

ALTER TABLE ranking_snapshots ADD COLUMN IF NOT EXISTS last_provider_success_at TIMESTAMPTZ;

-- Observed provider snapshots, not a retroactive official weekly archive.
CREATE TABLE IF NOT EXISTS ranking_snapshot_history (
    tour TEXT NOT NULL CHECK (tour IN ('ATP', 'WTA')),
    observed_at TIMESTAMPTZ NOT NULL,
    version TEXT NOT NULL,
    snapshot JSONB NOT NULL,
    row_count INTEGER NOT NULL CHECK (row_count > 0),
    PRIMARY KEY (tour, observed_at)
);

-- Seed only previously accepted real snapshots, using their actual change time.
INSERT INTO ranking_snapshot_history (tour, observed_at, version, snapshot, row_count)
SELECT tour, last_changed_at, version, snapshot, row_count
FROM ranking_snapshots
WHERE snapshot IS NOT NULL AND version IS NOT NULL AND last_changed_at IS NOT NULL AND row_count > 0
ON CONFLICT (tour, observed_at) DO NOTHING;

-- Cross-instance lease for ranking synchronization. The token fences writes
-- from an old process after a crash or after its lease expires.
CREATE TABLE IF NOT EXISTS ranking_sync_lease (
    name TEXT PRIMARY KEY,
    token TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
);

-- Update tokens are scoped to one ActivityKit activity, never APNs device tokens.
CREATE TABLE IF NOT EXISTS live_activity_subscriptions (
    activity_id TEXT PRIMARY KEY,
    secret_hash TEXT NOT NULL,
    match_key TEXT NOT NULL,
    token TEXT NOT NULL,
    bundle_identifier TEXT NOT NULL,
    environment TEXT NOT NULL,
    content_state JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '8 hours'
);
CREATE INDEX IF NOT EXISTS live_activity_match_idx ON live_activity_subscriptions (match_key, expires_at);

-- Competitive Fan Zone v1. Isolated from historical, client-scored bets and
-- personal share cards. Only server-verified result sources can award points.
CREATE TABLE IF NOT EXISTS fan_contests (
    id TEXT PRIMARY KEY,
    season INTEGER NOT NULL CHECK (season BETWEEN 1900 AND 2200),
    kind TEXT NOT NULL CHECK (kind IN ('predictions','bingo')),
    tour TEXT NOT NULL CHECK (tour IN ('ATP','WTA')),
    edition TEXT NOT NULL,
    starts_on DATE NOT NULL,
    time_zone TEXT NOT NULL,
    locks_at TIMESTAMPTZ NOT NULL,
    rules JSONB NOT NULL,
    schedule_source TEXT NOT NULL,
    published_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(season, kind, tour, edition)
);
CREATE TABLE IF NOT EXISTS fan_submissions (
    contest_id TEXT NOT NULL REFERENCES fan_contests(id),
    user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
    choices JSONB NOT NULL,
    version INTEGER NOT NULL CHECK (version > 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(contest_id,user_id)
);
CREATE TABLE IF NOT EXISTS fan_outcomes (
    contest_id TEXT NOT NULL REFERENCES fan_contests(id),
    question_id TEXT NOT NULL,
    outcome TEXT NOT NULL,
    evidence TEXT NOT NULL,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(contest_id,question_id)
);
CREATE TABLE IF NOT EXISTS fan_awards (
    contest_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    award_key TEXT NOT NULL,
    points INTEGER NOT NULL CHECK (points > 0 AND points <= 10000),
    awarded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(contest_id,user_id,award_key),
    FOREIGN KEY(contest_id,user_id) REFERENCES fan_submissions(contest_id,user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS fan_awards_user_idx ON fan_awards(user_id);

-- Verification challenges and account-scoped throttling share Postgres across
-- instances. Unverified legacy email accounts are not silently promoted.
ALTER TABLE auth_users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS auth_email_verification (
    user_id TEXT PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    issued_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    expires_at TIMESTAMPTZ NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 6)
);
CREATE TABLE IF NOT EXISTS auth_account_throttle (
    user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL,
    window_start TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    attempts INTEGER NOT NULL CHECK (attempts > 0),
    PRIMARY KEY(user_id,purpose)
);

-- Corrections retain the original awards and the exact previous result.
-- Signed ledger deltas carry an immutable event key, making replay harmless.
CREATE TABLE IF NOT EXISTS fan_outcome_corrections (
    contest_id TEXT NOT NULL REFERENCES fan_contests(id),
    correction_id TEXT NOT NULL,
    question_id TEXT NOT NULL,
    previous_outcome TEXT NOT NULL,
    previous_evidence TEXT NOT NULL,
    corrected_outcome TEXT NOT NULL,
    evidence TEXT NOT NULL,
    reason TEXT NOT NULL,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(contest_id,correction_id),
    FOREIGN KEY(contest_id,question_id) REFERENCES fan_outcomes(contest_id,question_id)
);
CREATE TABLE IF NOT EXISTS fan_award_adjustments (
    contest_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    event_key TEXT NOT NULL,
    award_key TEXT NOT NULL,
    delta INTEGER NOT NULL CHECK (delta <> 0 AND delta BETWEEN -10000 AND 10000),
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(contest_id,user_id,event_key,award_key),
    FOREIGN KEY(contest_id,user_id) REFERENCES fan_submissions(contest_id,user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS fan_adjustments_user_idx ON fan_award_adjustments(user_id);
