import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchStandings, validateStandings, RankingSyncError } from '../src/rankingSync.js';
import { handleRankingSyncRequest } from '../src/rankingSyncEndpoint.js';

const url = new URL('https://test.invalid/tennis?APIkey=not-a-real-secret');
const valid = { success: 1, result: [{ player_key: '1', player: 'Synthetic test player', place: '1', points: '10', league: 'ATP' }] };
const opts = { url, tour: 'ATP', sleep: async () => {}, jitter: () => 0 };
const json = (payload, status = 200, headers = {}) => new Response(JSON.stringify(payload), { status, headers });

test('429, 503 and recovery respect retry-after and exponential backoff', async () => {
  const delays = [];
  const responses = [json({}, 429, { 'retry-after': '10' }), json({}, 503), json(valid)];
  const result = await fetchStandings({ ...opts, fetchImpl: async () => responses.shift(), sleep: async ms => delays.push(ms) });
  assert.deepEqual(delays, [10000, 4000]);
  assert.deepEqual(result, valid);
});

test('long provider retry-after propagates instead of retrying prematurely', async () => {
  let count = 0;
  await assert.rejects(fetchStandings({ ...opts, fetchImpl: async () => { count++; return json({}, 429, { 'retry-after': '120' }); } }),
    error => error.retryable && error.retryAfter === 120);
  assert.equal(count, 1);
});

test('network timeout and HTTP 200 envelope 429 retry; no request details leak', async () => {
  let count = 0;
  const result = await fetchStandings({ ...opts, fetchImpl: async () => {
    count++;
    if (count === 1) throw new Error(url.toString());
    if (count === 2) return json({ success: 0, error: { code: 429 } });
    return json(valid);
  } });
  assert.equal(count, 3);
  assert.deepEqual(result, valid);
});

test('auth failure, malformed, empty, partial and wrong schema are critical and never retried', async () => {
  const scenarios = [
    () => json({}, 401), () => json({}, 403),
    () => new Response('not json', { status: 200 }),
    () => json({ success: 1, result: [] }),
    () => json({ ...valid, partial: true }),
    () => json({ ...valid, pagination: { total: 2 } }),
    () => json({ success: 0, result: [] }),
    () => json(valid, 206)
  ];
  for (const scenario of scenarios) {
    let count = 0;
    await assert.rejects(fetchStandings({ ...opts, fetchImpl: async () => { count++; return scenario(); } }), e => e.retryable === false);
    assert.equal(count, 1);
  }
});

test('strict rows reject booleans, missing league, absent first place and significant count loss', () => {
  const row = valid.result[0];
  for (const candidate of [{ ...row, points: false }, { ...row, league: undefined }, { ...row, place: 2 }, null]) {
    assert.throws(() => validateStandings({ success: 1, result: [candidate] }, 'ATP'));
  }
  assert.throws(() => validateStandings(valid, 'ATP', 2));
});

test('endpoint differentiates exhausted transient and critical provider errors', async () => {
  const env = { RANKING_SYNC_TOKEN: 'x'.repeat(48) };
  const params = { authorization: 'Bearer ' + env.RANKING_SYNC_TOKEN, env, pool: {} };
  for (const retryable of [true, false]) {
    const result = await handleRankingSyncRequest({ ...params, sync: async () => {
      throw new AggregateError([new RankingSyncError(retryable ? 'provider_temporary' : 'provider_auth', 'redacted', { retryable, retryAfter: 60 })]);
    } });
    assert.equal(result.status, 503);
    assert.equal(result.body.retryable, retryable);
    assert.equal(result.retryAfter, 60);
  }
});

test('full-size response with missing top-100 position is rejected, ties are accepted', () => {
  const rows = Array.from({length: 140}, (_, i) => ({
    player_key: String(i + 1), player: 'Synthetic player ' + (i + 1),
    place: i + 1, points: String(1000 - i), league: 'ATP'
  }));
  const payload = result => ({ success: 1, result });
  assert.equal(validateStandings(payload(rows), 'ATP', 140, 100).rows.length, 140);
  assert.throws(() => validateStandings(payload(rows.filter(r => r.place !== 15)), 'ATP', 140, 100), /missing top-ranked/);
  assert.throws(() => validateStandings(payload(rows.slice(0, 99)), 'ATP', 0, 100), /minimum coverage/);
  const tied = rows.map(r => r.place === 15 ? {...r, place: 14, points: rows[13].points} : r);
  assert.equal(validateStandings(payload(tied), 'ATP', 140, 100).rows.length, 140);
});

test('ranking validation catches point inversions and unequal ties beyond the top 100', () => {
  const rows = Array.from({length: 150}, (_, i) => ({
    player_key: String(i + 1), player: 'Synthetic ' + (i + 1),
    place: i + 1, points: String(1000 - i), league: 'WTA'
  }));
  const payload = result => ({success: 1, result});
  assert.equal(validateStandings(payload(rows), 'WTA', 150, 100).rows.length, 150);
  const inversion = rows.map((r,i) => i === 125 ? {...r, points: '9999'} : r);
  assert.throws(() => validateStandings(payload(inversion), 'WTA', 150, 100), /Points increase/);
  const tied = rows.map((r,i) => i === 125 ? {...r, place: 125} : r);
  assert.throws(() => validateStandings(payload(tied), 'WTA', 150, 100), /Inconsistent tied/);
  for (const points of ['1e3', '0x10', '10.0', '10.5']) {
    assert.throws(() => validateStandings(payload([{...rows[0], points}]), 'WTA'), /Invalid standings row/);
  }
});
