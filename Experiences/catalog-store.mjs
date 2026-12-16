import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import path from 'node:path';

function validateKey(key) {
  if (typeof key !== 'string' || key.length > 180 || !/^v2:2026:[A-Za-z0-9:_-]+$/.test(key)) {
    throw new TypeError('Invalid catalog cache key');
  }
}

function validateEntry(entry) {
  if (!Number.isSafeInteger(entry?.at) || entry.at < 0 || !Array.isArray(entry.items) ||
      typeof entry.partial !== 'boolean' || typeof entry.stale !== 'boolean') {
    throw new TypeError('Invalid catalog cache entry');
  }
  return entry;
}

// Compare request starts, not completion times. A late response cannot undo a
// newer refresh. A tie may improve coverage or freshness but cannot reduce either.
function canReplace(previous, next) {
  if (!previous) return true;
  if (previous.at > next.at || (!previous.partial && next.partial) || (!previous.stale && next.stale)) return false;
  return previous.at < next.at || previous.partial !== next.partial || previous.stale !== next.stale;
}

// Reuse the server's pg pool. Keep the comparison inside ON CONFLICT, where
// PostgreSQL holds the row lock even when updates come from different processes.
export function postgresCatalogStore(pool) {
  function decode(row) {
    return validateEntry({ ...row.payload, at:Number(row.requested_at_ms), partial:row.partial, stale:row.stale });
  }
  async function get(key) {
    validateKey(key);
    const { rows } = await pool.query(
      'SELECT requested_at_ms, partial, stale, payload FROM matchpoint_catalog_cache WHERE cache_key = $1', [key]);
    return rows.length ? decode(rows[0]) : null;
  }
  async function put(key, entry) {
    validateKey(key);
    const { at, partial, stale, ...payload } = validateEntry(entry);
    const { rows } = await pool.query(`
      INSERT INTO matchpoint_catalog_cache AS saved (cache_key, requested_at_ms, partial, stale, payload)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (cache_key) DO UPDATE
      SET requested_at_ms = EXCLUDED.requested_at_ms, partial = EXCLUDED.partial,
          stale = EXCLUDED.stale, payload = EXCLUDED.payload
      WHERE saved.requested_at_ms <= EXCLUDED.requested_at_ms
        AND (saved.partial OR NOT EXCLUDED.partial)
        AND (saved.stale OR NOT EXCLUDED.stale)
        AND (saved.requested_at_ms < EXCLUDED.requested_at_ms
             OR saved.partial <> EXCLUDED.partial OR saved.stale <> EXCLUDED.stale)
      RETURNING requested_at_ms, partial, stale, payload`,
      [key, at, partial, stale, JSON.stringify(payload)]);
    // A rejected update returns no row. Fetch the winning snapshot with a new
    // statement snapshot so a concurrent insert is visible as well.
    return rows.length ? decode(rows[0]) : get(key);
  }
  return { get, put };
}

// Local development only. Serialize per file across adapters in this process.
// An atomic rename keeps the last valid file readable throughout a refresh.
const pendingWrites = new Map();
export function fileCatalogStore(directory) {
  const root = path.resolve(directory);
  function filename(key) {
    validateKey(key);
    // A provider key may be case sensitive even on a case-insensitive disk.
    return path.join(root, createHash('sha256').update(key).digest('hex') + '.json');
  }
  async function read(file) {
    try {
      return validateEntry(JSON.parse(await readFile(file, 'utf8')));
    } catch (error) {
      if (error.code === 'ENOENT' || error instanceof SyntaxError || error instanceof TypeError) return null;
      throw error;
    }
  }
  async function get(key) {
    const file = filename(key);
    await pendingWrites.get(file)?.catch(() => {});
    return read(file);
  }
  async function put(key, entry) {
    const file = filename(key);
    const json = JSON.stringify(validateEntry(entry));
    const next = validateEntry(JSON.parse(json));
    const prior = pendingWrites.get(file) ?? Promise.resolve();
    const task = prior.catch(() => {}).then(async () => {
      const previous = await read(file);
      if (!canReplace(previous, next)) return previous;
      await mkdir(root, { recursive:true, mode:0o700 });
      const temp = file + '.' + randomUUID() + '.tmp';
      const handle = await open(temp, 'wx', 0o600);
      try {
        try {
          await handle.writeFile(json);
          await handle.sync();
        } finally {
          await handle.close();
        }
        await rename(temp, file);
      } catch (error) {
        await unlink(temp).catch(() => {});
        throw error;
      }
      return next;
    });
    pendingWrites.set(file, task);
    try { return await task; }
    finally { if (pendingWrites.get(file) === task) pendingWrites.delete(file); }
  }
  return { get, put };
}
