# Competitive Fan Zone (staging only)

The previous bets/profile endpoints allowed clients to claim another user's record name and arbitrary payout. The web Bingo in Experiences is a personal card with manually marked events, not a competition. Neither legacy data source is eligible for competitive awards. The legacy APIs keep their data and operate with authenticated server-assigned owners for new writes. Legacy leaderboard responses are explicitly unverified; old CloudKit rows remain recreational.

## New endpoints (FAN_ZONE_ENABLED=true; PostgreSQL required)
- GET /fan-zone/v1/contests?season=YYYY: list published, immutable competition editions.
- GET/POST /fan-zone/v1/contests/:id/submission: authenticated account's own choices; POST requires version and choices. Exact replay is idempotent; stale edits or late submissions return 409.
- GET /fan-zone/v1/leaderboard?season=YYYY&limit=50: authenticated, points summed from immutable ledger, points DESC then award count DESC then stable account UUID. No user id in responses.
- POST /fan-zone/v1/admin/contests: dedicated FAN_ZONE_ADMIN_TOKEN (32+ characters), trusted verified schedule reference, explicit season, tour, edition, start date, IANA time zone and rules.
- POST /fan-zone/v1/admin/contests/:id/outcomes: same operator credential, explicit question ID, final outcome and evidence reference. Never expose credential to clients. Before deadline, unknown and contradictory outcomes rejected. Replays credit once. Operator must verify the evidence; this is NOT an automatic provider-result adapter.

Deadline = midnight on main-draw start date in the event's actual local time zone, evaluated using PostgreSQL clock_timestamp(). Immutable published rules; no silently extending deadlines. Predictions store only whitelisted answer IDs. Bingo requires exactly 24 distinct approved objective events with free center, server-configured SAFE/BOLD/WILD and point values. Rows, columns, both diagonals and full-board bonus computed from verified outcomes. No customer-provided score, timestamps or identity. No invented events, contestants, schedules or awards are seeded. Personal Bingo keeps its existing manual/share behavior and does not award competitive points.

## Deployment gates
- Additive schema in Backend/schema.sql: fan_contests, fan_submissions, fan_outcomes, fan_awards. Run in verified Neon staging before deploy; activate flag only staging.
- iOS requires new build and login. Account token moved to origin-bound Keychain; old plaintext tokens without known origin require sign-in again. Backend hashes new tokens; previous database sessions remain valid until expiry/revocation. Recovery codes no longer printed in default logs; secure mail configuration needed.
- Actual scoring requires reviewed competition definitions, point schedule and verified result evidence. No operator credential is configured automatically. Never use synthetic fixtures as competitions.
- Before production: test actual two-account login/competition on staging, verify Apple sign-in and real recovery mail, verify email ownership/Sybil controls, review rate limits, load test scoring across instances, design audited correction/reversal for official result corrections, define season-specific published rules and trusted feed adapter, validate iOS UI and accessibility. Do not enable until release approval.
- To roll back disable FAN_ZONE_ENABLED on applicable environment; keep additive tables intact; never delete user data. No migration of untrusted legacy scores. 
- Old iOS automatic timeline SocialEventGenerator was intentionally removed in repository source. The old four test cases referencing it were superseded with current social security regression tests; independent projection/doubles assertions were preserved. Obsolete URL accessor references and failable TournamentDTO test calls corrected. Full plan remains unfiltered.

Production is not authorized; changes only in test branch.
