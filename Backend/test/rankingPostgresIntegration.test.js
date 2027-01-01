import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { rankingCoverage, rankingHistory } from '../src/rankingHistory.js';
import { handleRankingSyncRequest } from '../src/rankingSyncEndpoint.js';
import { rankingSnapshotIsStale, syncAllRankingsWithLock } from '../src/rankingSync.js';

// Synthetic contract data only: this verifies real SQL, never provider coverage.
const env = { API_TENNIS_KEY: 'synthetic-test-only', RANKING_SYNC_TOKEN: 't'.repeat(48) };
const authorization = 'Bearer ' + env.RANKING_SYNC_TOKEN;
const sample = (tour, delta = 0) => Array.from({length: 120}, (_, i) => ({
  player_key: tour + '-' + (i + 1), player: 'Synthetic ' + (i + 1),
  place: i + 1, league: tour, points: String(1000 - i + delta)
}));
const response = rows => new Response(JSON.stringify({ success: 1, result: rows }), { status: 200 });

test('isolated PostgreSQL engine: atomic publication, independent tours, stale fallback, lock and recovery', async () => {
  const db = await PGlite.create();
  try {
    await db.exec(await readFile(new URL('../schema.sql', import.meta.url), 'utf8'));
    const pool = {
      async query(sql, params = []) {
        const r = await db.query(sql, params);
        return { rows: r.rows, rowCount: r.rows.length || r.affectedRows || 0 };
      }
    };
    let mode = 'initial';
    let providerCalls = 0;
    let observation = new Date('2026-12-31T23:59:00Z');
    const sync = ({pool}) => syncAllRankingsWithLock({ pool, env, now: () => observation, sleep: async () => {}, jitter: () => 0,
      fetchImpl: async url => {
        providerCalls++;
        const tour = url.searchParams.get('event_type');
        if (mode === 'temporary' && tour === 'ATP') return new Response('', {status: 429});
        if (mode === 'critical' && tour === 'ATP') return response(sample(tour).filter(r => r.place !== 15));
        return response(sample(tour, mode === 'initial' ? 0 : 100));
      }
    });
    const request = (auth = authorization) => handleRankingSyncRequest({pool, env, sync, authorization: auth});
    const stored = async tour => (await db.query('SELECT * FROM ranking_snapshots WHERE tour=$1', [tour])).rows[0];

    assert.equal((await request('Bearer invalid')).status, 401);
    assert.equal(providerCalls, 0);
    const accepted = await request();
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.rankings.length, 2);
    const initialATP = await stored('ATP');
    const initialWTA = await stored('WTA');
    assert.equal(initialATP.row_count, 120);
    assert.equal(initialATP.snapshot.result.length, 120);
    assert.equal(rankingSnapshotIsStale(initialATP, observation.getTime()), false);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM ranking_snapshot_history')).rows[0].n, 2);
    observation = new Date('2027-01-01T00:01:00Z');

    mode = 'temporary';
    const before = providerCalls;
    const temporary = await request();
    assert.equal(temporary.status, 503);
    assert.equal(temporary.body.retryable, true);
    assert.equal(providerCalls - before, 4); // 3 ATP attempts, 1 WTA
    const retained = await stored('ATP');
    assert.deepEqual(retained.snapshot, initialATP.snapshot);
    assert.equal(retained.version, initialATP.version);
    assert.deepEqual(retained.last_success_at, initialATP.last_success_at);
    assert.equal(rankingSnapshotIsStale(retained), true);
    assert.notEqual((await stored('WTA')).version, initialWTA.version);

    mode = 'critical';
    const rejected = await request();
    assert.equal(rejected.status, 503);
    assert.equal(rejected.body.retryable, false);
    assert.deepEqual((await stored('ATP')).snapshot, initialATP.snapshot);

    await db.query("INSERT INTO ranking_sync_lease VALUES ('rankings', 'another-worker', clock_timestamp() + interval '2 minutes')");
    assert.equal((await request()).status, 409);
    await db.query("UPDATE ranking_sync_lease SET expires_at = clock_timestamp() - interval '1 second'");
    mode = 'recovered';
    assert.equal((await request()).status, 200);
    const recovered = await stored('ATP');
    assert.notEqual(recovered.version, initialATP.version);
    assert.equal(recovered.last_error, null);
    assert.equal(rankingSnapshotIsStale(recovered, observation.getTime()), false);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM ranking_snapshot_history')).rows[0].n, 4);
    observation = new Date('2027-01-01T02:01:00Z');
    assert.equal((await request()).status, 200);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM ranking_snapshot_history')).rows[0].n, 4);
    const history = await rankingHistory(pool, new URLSearchParams('tour=ATP&player_key=ATP-1'));
    assert.equal(history.status, 200);
    assert.equal(history.body.completeOfficialHistory, false);
    assert.equal(history.body.observations.length, 2);
    assert.equal(history.body.observations[0].observedAt, '2026-12-31T23:59:00.000Z');
    assert.equal(history.body.observations[1].observedAt, '2027-01-01T00:01:00.000Z');
    assert.equal(history.body.observations[1].pointsChange, 100);
    assert.equal(history.body.observations[1].positionChange, 0);
    const absent = await rankingHistory(pool, new URLSearchParams('tour=ATP&player_key=not-present'));
    assert.ok(absent.body.observations.every(row => row.rank === null && row.points === null));
    assert.equal((await rankingHistory(pool, new URLSearchParams('tour=unknown&player_key=a'))).status, 400);
    assert.equal(rankingCoverage(true).modalities.filter(row => row.status === 'no_validated_source').length, 10);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM ranking_snapshots')).rows[0].n, 2);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM ranking_sync_lease')).rows[0].n, 0);
  } finally {
    await db.close();
  }
});
