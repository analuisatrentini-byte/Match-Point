import { createHash, randomUUID } from 'node:crypto';
import { buildAPITennisURL, classifyCatalogResponse } from './apiTennisProxy.js';
import { setTimeout as sleepDefault } from 'node:timers/promises';

export class RankingSyncError extends Error {
  constructor(code, message, { retryable = false, retryAfter = 0 } = {}) {
    super(message);
    this.code = code;
    this.retryable = retryable;
    this.retryAfter = retryAfter;
  }
}

const critical = (message) => new RankingSyncError('invalid_standings', message);
const temporary = (message, retryAfter = 0) =>
  new RankingSyncError('provider_temporary', message, { retryable: true, retryAfter });

function retryDelay(value) {
  if (!value) return 0;
  if (/^\d+$/.test(value)) return Math.min(Number(value), 86_400);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, Math.ceil((date - Date.now()) / 1000)) : 0;
}

// Exactly bounded GET retries: three 30-second attempts plus two waits of
// at most 15s, inside the three-minute shared lease. No body/URL is logged.
export async function fetchStandings({ url, tour, fetchImpl = fetch, sleep = sleepDefault, jitter = Math.random }) {
  const attempts = 3;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let failure;
    try {
      const response = await fetchImpl(url, {
        headers: { accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(30_000)
      });
      const status = response.status ?? (response.ok ? 200 : 0);
      const retryAfter = retryDelay(response.headers?.get?.('retry-after'));
      if ([408, 425, 429, 500, 502, 503, 504].includes(status)) {
        await response.body?.cancel?.().catch(() => {});
        throw temporary(`Provider HTTP ${status}`, retryAfter);
      }
      if (status === 401 || status === 403) {
        await response.body?.cancel?.().catch(() => {});
        throw new RankingSyncError('provider_auth', `Provider HTTP ${status}`);
      }
      if (!response.ok || status !== 200) {
        await response.body?.cancel?.().catch(() => {});
        throw new RankingSyncError('provider_contract', `Unexpected provider HTTP ${status}`);
      }
      let payload;
      try { payload = await response.json(); }
      catch (error) {
        if (error?.name === 'AbortError' || error?.name === 'TimeoutError' || error instanceof TypeError) throw temporary('Provider body interrupted');
        throw critical('Provider returned invalid JSON');
      }
      const issue = classifyCatalogResponse('get_standings', status, JSON.stringify(payload));
      if (issue === '429') throw temporary('Provider rate limit (envelope 429)', retryAfter);
      if (issue) throw critical(`Invalid provider standings envelope (${issue})`);
      return payload;
    } catch (error) {
      failure = error instanceof RankingSyncError ? error
        : temporary('Provider network or timeout');
    }
    console.warn(JSON.stringify({ event: 'ranking_provider_attempt_failed', tour, attempt,
      code: failure.code, retryable: failure.retryable, retryAfter: failure.retryAfter }));
    if (!failure.retryable || attempt === attempts) throw failure;
    const delay = Math.max(2 ** attempt + jitter(), failure.retryAfter);
    // Never retry earlier than Retry-After or wait beyond the fenced lease.
    if (delay > 15) throw failure;
    await sleep(delay * 1000);
  }
}

// Errors reaching the database/status/log are controlled labels. Unknown
// database exceptions can include connection information or raw server text.
function safeFailure(error) {
  if (error instanceof RankingSyncError) return error;
  return new RankingSyncError('database_or_internal', 'Ranking database/internal failure', { retryable: true });
}


// An hourly schedule can be delayed by the scheduler. After three hours
// without an accepted provider response, or a failed latest attempt, clients
// must not record the retained snapshot as a successful fresh sync.
export function rankingSnapshotIsStale(row, now = Date.now()) {
  const lastSuccess = row?.last_success_at == null ? NaN : new Date(row.last_success_at).getTime();
  return Boolean(row?.last_error) || !Number.isFinite(lastSuccess) || now - lastSuccess > 3 * 60 * 60 * 1000;
}

// API Tennis does not currently provide an official publication date in the
// standings payload. The hash identifies content, not official freshness.
function integerField(value) {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? value : NaN;
  if (typeof value !== 'string' || !/^[0-9]+$/.test(value.trim())) return NaN;
  return Number(value.trim());
}

export function validateStandings(payload, tour, previousCount = 0, minimumRows = 1) {
  if (payload?.success !== 1 || !Array.isArray(payload.result) || !payload.result.length) throw critical('Empty or unsuccessful standings response');
  const ids = new Set();
  const rows = payload.result.map((row) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw critical('Invalid standings row');
    const id = ['string', 'number'].includes(typeof row.player_key) ? String(row.player_key).trim() : '';
    const rank = integerField(row.place), points = integerField(row.points);
    if (!id || row.place == null || row.points == null || String(row.place).trim() === '' || String(row.points).trim() === '' || typeof row.player !== 'string' || !row.player.trim() || !['number','string'].includes(typeof row.place) || !['number','string'].includes(typeof row.points) || !Number.isSafeInteger(rank) || rank < 1 || !Number.isSafeInteger(points) || points < 0 || typeof row.league !== 'string' || row.league.toUpperCase() !== tour) throw critical('Invalid standings row');
    if (ids.has(id)) throw critical('Duplicate player in standings');
    ids.add(id);
    return { ...row, player_key: id, place: rank, points: String(points) };
  }).sort((a, b) => a.player_key.localeCompare(b.player_key));
  // Verify the first 100 positions: a large response can still omit
  // highly ranked players. Competition and dense ties are allowed.
  if (rows.length < minimumRows) throw critical('Standings below minimum coverage');
  const ranked = [...rows].sort((a, b) => a.place - b.place);
  // Check points and tie integrity throughout the ranking, not only top 100.
  // A missing low-ranked player can still leave a structurally valid response;
  // detecting that requires a same-publication authoritative reference.
  let previousPoints = Infinity;
  for (let i = 0; i < ranked.length; i++) {
    const points = Number(ranked[i].points);
    if (points > previousPoints) throw critical('Points increase at a lower ranking position');
    if (i && ranked[i].place === ranked[i - 1].place && ranked[i].points !== ranked[i - 1].points) {
      throw critical('Inconsistent tied ranking points');
    }
    previousPoints = points;
  }
  let next = 1;
  for (let i = 0; i < ranked.length && next <= Math.min(100, minimumRows);) {
    const rank = ranked[i].place;
    if (rank > next || (i === 0 && rank !== 1)) throw critical('Standings missing top-ranked positions');
    let end = i + 1;
    while (end < ranked.length && ranked[end].place === rank) {
      if (ranked[end].points !== ranked[i].points) throw critical('Inconsistent tied ranking points');
      end++;
    }
    next = rank + (end - i);
    i = end;
  }
  if (next <= Math.min(100, minimumRows)) throw critical('Standings missing top-ranked positions');
  if (previousCount && rows.length < Math.ceil(previousCount * 0.8)) throw critical('Suspiciously incomplete standings response');
  const hash = createHash('sha256').update(JSON.stringify(rows)).digest('hex');
  return { rows, hash };
}

export async function syncRankingTour({ pool, tour, env = process.env, fetchImpl = fetch, now = () => new Date(), leaseToken = null, sleep, jitter, minimumRows = 100 }) {
  if (!pool || !['ATP', 'WTA'].includes(tour)) throw new Error('Database and valid tour required');
  const started = now();
  await pool.query(`INSERT INTO ranking_snapshots (tour, last_attempt_at) VALUES ($1,$2)
    ON CONFLICT (tour) DO UPDATE SET last_attempt_at = GREATEST(ranking_snapshots.last_attempt_at, EXCLUDED.last_attempt_at)`, [tour, started]);
  try {
    const previous = await pool.query('SELECT row_count, snapshot FROM ranking_snapshots WHERE tour=$1', [tour]);
    let url;
    try { url = buildAPITennisURL(`/tennis?method=get_standings&event_type=${tour}`, env); }
    catch { throw new RankingSyncError('provider_configuration', 'Provider URL/key not configured'); }
    const payload = await fetchStandings({ url, tour, fetchImpl, sleep, jitter });
    await pool.query('UPDATE ranking_snapshots SET last_provider_success_at=$2 WHERE tour=$1 AND (last_provider_success_at IS NULL OR last_provider_success_at <= $2)', [tour, now()]);
    const { rows, hash } = validateStandings(payload, tour, previous.rows[0]?.row_count ?? 0, minimumRows);
    const oldRows = previous.rows[0]?.snapshot?.result ?? [];
    const old = new Map(oldRows.map(row => [String(row.player_key), row]));
    const incoming = new Set(rows.map(row => row.player_key));
    const changes = { added: 0, removed: 0, rank: 0, points: 0 };
    for (const row of rows) {
      const prior = old.get(row.player_key);
      if (!prior) changes.added++;
      else {
        if (Number(prior.place) !== row.place) changes.rank++;
        if (Number(prior.points) !== Number(row.points)) changes.points++;
      }
    }
    for (const id of old.keys()) if (!incoming.has(id)) changes.removed++;
    const finished = now();
    // One statement publishes the whole JSON snapshot and its metadata atomically.
    // A late response cannot replace a newer attempt's accepted snapshot.
    const result = await pool.query(`WITH published AS (UPDATE ranking_snapshots SET
      snapshot = $2::jsonb, row_count = $3, version = $4,
      last_success_at = $5, last_changed_at = CASE WHEN version IS DISTINCT FROM $4 THEN $5 ELSE last_changed_at END,
      last_error = NULL, accepted_attempt_at = $6
      WHERE tour = $1 AND (accepted_attempt_at IS NULL OR accepted_attempt_at <= $6)
        AND ($7::text IS NULL OR EXISTS (SELECT 1 FROM ranking_sync_lease
          WHERE name = 'rankings' AND token = $7 AND expires_at > clock_timestamp()))
      RETURNING tour, last_changed_at, version, snapshot, row_count
    ), archived AS (
      INSERT INTO ranking_snapshot_history (tour, observed_at, version, snapshot, row_count)
      SELECT tour, last_changed_at, version, snapshot, row_count FROM published
      ON CONFLICT (tour, observed_at) DO NOTHING
      RETURNING tour
    ) SELECT version FROM published`, [tour, JSON.stringify({ success: 1, result: rows }), rows.length, hash, finished, started, leaseToken]);
    if (result.rowCount !== 1) throw new RankingSyncError('lease_expired', 'Ranking snapshot was not published: lease expired or a newer attempt won', { retryable: true });
    // pool.query resolves after its autonomous statement has committed.
    console.info(JSON.stringify({ event: 'ranking_sync_success', tour, count: rows.length, version: hash, changes, published: true }));
    return { tour, count: rows.length, version: hash, published: true };
  } catch (error) {
    const failure = safeFailure(error);
    await pool.query('UPDATE ranking_snapshots SET last_error=$2 WHERE tour=$1 AND last_attempt_at=$3', [tour, failure.message, started]).catch(() => {});
    console.error(JSON.stringify({ event: 'ranking_sync_failure', tour, code: failure.code, retryable: failure.retryable, error: failure.message }));
    throw failure;
  }
}

export async function syncAllRankings(options) {
  const results = await Promise.allSettled(['ATP', 'WTA'].map(tour => syncRankingTour({ ...options, tour })));
  if (results.some(result => result.status === 'rejected')) throw new AggregateError(results.filter(r => r.status === 'rejected').map(r => r.reason), 'Ranking sync failed');
  return results.map(result => result.value);
}

// A bounded database lease avoids holding a Postgres transaction open during
// provider network calls and works with PgBouncer transaction pooling. The
// publishing query fences expired/replaced tokens, so a late process cannot
// overwrite a newer sync. Every entry point must use this wrapper.
export async function syncAllRankingsWithLock({ pool, ...options }) {
  return withRankingSyncLease(pool, token => syncAllRankings({ ...options, pool, leaseToken: token }));
}

async function withRankingSyncLease(pool, operation) {
  if (!pool) throw new Error('Database required');
  const token = randomUUID();
  const lease = await pool.query(`INSERT INTO ranking_sync_lease (name, token, expires_at)
    VALUES ('rankings', $1, clock_timestamp() + interval '3 minutes')
    ON CONFLICT (name) DO UPDATE SET token = EXCLUDED.token, expires_at = EXCLUDED.expires_at
    WHERE ranking_sync_lease.expires_at <= clock_timestamp()
    RETURNING token`, [token]);
  if (lease.rowCount !== 1) return { locked: true };
  try {
    const results = await operation(token);
    return { locked: false, results };
  } finally {
    await pool.query("DELETE FROM ranking_sync_lease WHERE name = 'rankings' AND token = $1", [token]).catch(error => {
      console.error(JSON.stringify({ event: 'ranking_sync_lease_release_failed', code: 'database_or_internal' }));
    });
  }
}

// Recheck after acquiring the shared lease: another process may already have
// refreshed the data since the HTTP request read the stale snapshot. A failed
// request is retried at most once every 15 minutes per tour, even after restart.
// This is a fallback for active users, not a replacement for a scheduler.
export async function syncDueRankingsWithLock({ pool, ...options }) {
  return withRankingSyncLease(pool, async token => {
    const due = await pool.query(`SELECT tours.tour FROM (VALUES ('ATP'), ('WTA')) AS tours(tour)
      LEFT JOIN ranking_snapshots AS s ON s.tour = tours.tour
      WHERE (s.last_success_at IS NULL OR s.last_success_at < clock_timestamp() - interval '3 hours' OR s.last_error IS NOT NULL)
        AND (s.last_attempt_at IS NULL OR s.last_attempt_at < clock_timestamp() - interval '15 minutes')`);
    const tours = due.rows.map(row => row.tour).filter(tour => tour === 'ATP' || tour === 'WTA');
    const results = await Promise.allSettled(tours.map(tour => syncRankingTour({ ...options, pool, tour, leaseToken: token })));
    if (results.some(result => result.status === 'rejected')) {
      throw new AggregateError(results.filter(result => result.status === 'rejected').map(result => result.reason), 'Demand ranking sync failed');
    }
    return results.map(result => result.value);
  });
}

// Multiple simultaneous page requests share one background task. The database
// lease and persisted cooldown protect across instances and restarts.
export function createDemandRankingRefresh({ pool, sync = syncDueRankingsWithLock, log = console.error, now = Date.now }) {
  let inFlight = null;
  let lastStartedAt = null;
  return () => {
    if (!pool || inFlight) return inFlight;
    const currentTime = now();
    // Avoid repeated lease writes for public requests while the persisted
    // provider cooldown prevents a new sync. Database protection remains
    // authoritative across instances and after a restart.
    if (lastStartedAt !== null && currentTime >= lastStartedAt && currentTime - lastStartedAt < 30_000) return null;
    lastStartedAt = currentTime;
    inFlight = Promise.resolve().then(() => sync({ pool }))
      .catch(error => { log(JSON.stringify({ event: 'ranking_demand_sync_failure', code: 'sync_failed' })); })
      .finally(() => { inFlight = null; });
    return inFlight;
  };
}
