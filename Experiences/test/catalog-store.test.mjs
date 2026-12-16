import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileCatalogStore, postgresCatalogStore } from '../catalog-store.mjs';

const key = 'v2:2026:tournament:12:2026-01';
const snapshot = (tick, overrides = {}) => ({
  at: 1767225600000 + tick, items: [{ id: tick, name: 'São Paulo' }],
  partial: false, stale: false, months: ['2026-01'], ...overrides
});

async function temporaryDirectory(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'match-time-cache-'));
  t.after(() => rm(directory, { recursive:true, force:true }));
  return directory;
}

async function verifyWrites(first, second) {
  assert.equal(await first.get(key), null);
  const partial = snapshot(1, { partial:true, stale:true });
  assert.deepEqual(await first.put(key, partial), partial);
  assert.deepEqual(await second.put(key, snapshot(1)), snapshot(1));
  for (const rejected of [
    snapshot(0), snapshot(1, { items:[] }), snapshot(2, { partial:true }),
    snapshot(3, { stale:true }), snapshot(4, { partial:true, stale:true })
  ]) {
    assert.deepEqual(await first.put(key, rejected), snapshot(1));
    assert.deepEqual(await second.get(key), snapshot(1));
  }
  const writes = [3, 28, 2, 18, 7, 45, 26, 5, 60, 80, 27, 64, 33, 4, 9, 19];
  await Promise.all(writes.map((tick, i) =>
    (i % 2 ? first : second).put(key, snapshot(tick, { stale:tick === 80, partial:tick === 64 }))));
  assert.deepEqual(await first.get(key), snapshot(60));
  const fresh = snapshot(90);
  await second.put(key, fresh);
  fresh.items[0].name = 'modified';
  assert.deepEqual(await first.get(key), snapshot(90));
  await first.put('v2:2026:ranking:ATP', snapshot(1));
  assert.equal(await second.get('v2:2026:ranking:atp'), null);
  assert.equal(await second.get('v2:2026:ranking:WTA'), null);
  for (const bad of ['v2:2026:../cards', 'v2:2026:', 'v2:2026:' + 'x'.repeat(173), 'cards']) {
    await assert.rejects(first.get(bad), /Invalid catalog cache key/);
    await assert.rejects(first.put(bad, snapshot(1)), /Invalid catalog cache key/);
  }
  for (const invalid of [{ items:null }, { at:-1 }, { partial:undefined }, { stale:'false' }]) {
    await assert.rejects(first.put(key, snapshot(100, invalid)), /Invalid catalog cache entry/);
  }
  assert.deepEqual(await second.get(key), snapshot(90));
}

test('file cache serializes concurrent writers, rejects regressions and survives a new adapter', async t => {
  const directory = await temporaryDirectory(t);
  await verifyWrites(fileCatalogStore(directory), fileCatalogStore(directory));
  assert.deepEqual(await fileCatalogStore(directory).get(key), snapshot(90));
  assert.equal((await readdir(directory)).filter(name => name.endsWith('.tmp')).length, 0);
});

test('malformed local snapshots are recoverable misses', async t => {
  const directory = await temporaryDirectory(t);
  const store = fileCatalogStore(directory);
  await store.put(key, snapshot(1));
  const [filename] = await readdir(directory);
  for (const invalid of ['{', '{"items":null}']) {
    await writeFile(path.join(directory, filename), invalid);
    assert.equal(await store.get(key), null);
    assert.deepEqual(await store.put(key, snapshot(2)), snapshot(2));
  }
});

// Optional, isolated integration check. Set MATCH_POINT_TEST_PGLITE=1 with
// @electric-sql/pglite resolvable locally or via NODE_PATH. Never uses a URL.
test('PostgreSQL cache is monotonic, migration is repeatable, cards survive database restart', {
  skip: process.env.MATCH_POINT_TEST_PGLITE !== '1'
}, async t => {
  const { PGlite } = createRequire(import.meta.url)('@electric-sql/pglite');
  const dataDir = path.join(await temporaryDirectory(t), 'postgres');
  const migration = await readFile(new URL('../catalog-cache.sql', import.meta.url), 'utf8');
  const schema = await readFile(new URL('../schema.sql', import.meta.url), 'utf8');
  const db = await PGlite.create(dataDir);
  const cards = 'SELECT * FROM matchpoint_experience_cards ORDER BY id';
  let before;
  try {
    await db.exec(schema);
    await db.exec(`INSERT INTO matchpoint_experience_cards (id, kind, data, token_hash, locked, version)
      VALUES ('b', 'bingo', '{"cells":[{"marked":true}]}', 'hash-b', true, 5),
             ('w', 'wrapped', '{"favorite":"match"}', 'hash-w', false, 3)`);
    before = (await db.query(cards)).rows;
    await db.exec(migration);
    await verifyWrites(postgresCatalogStore(db), postgresCatalogStore(db));
    await db.exec(migration);
    assert.deepEqual((await db.query(cards)).rows, before);
  } finally {
    await db.close();
  }
  const reopened = await PGlite.create(dataDir);
  try {
    assert.deepEqual((await reopened.query(cards)).rows, before);
    assert.deepEqual(await postgresCatalogStore(reopened).get(key), snapshot(90));
    assert.equal((await reopened.query('SELECT COUNT(*)::int AS n FROM matchpoint_catalog_cache')).rows[0].n, 2);
  } finally {
    await reopened.close();
  }
});
