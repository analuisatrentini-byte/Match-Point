import { createHash, timingSafeEqual } from 'node:crypto';
import { RankingSyncError, syncAllRankingsWithLock } from './rankingSync.js';

// The dedicated bearer token is never sent upstream or returned in responses.
export function rankingSyncAuthorized(authorization, env = process.env) {
  const secret = env.RANKING_SYNC_TOKEN;
  if (typeof secret !== 'string' || secret.length < 32) return false;
  const supplied = typeof authorization === 'string' && authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  const hash = value => createHash('sha256').update(value).digest();
  return timingSafeEqual(hash(secret), hash(supplied));
}

export async function handleRankingSyncRequest({ authorization, pool, env = process.env, sync = syncAllRankingsWithLock }) {
  const secret = env.RANKING_SYNC_TOKEN;
  if (typeof secret !== 'string' || secret.length < 32) {
    return { status: 503, body: { ok: false, error: 'Ranking sync not configured', code: 'configuration', retryable: false } };
  }
  if (!rankingSyncAuthorized(authorization, env)) {
    return { status: 401, body: { ok: false, error: 'Unauthorized', code: 'unauthorized', retryable: false } };
  }
  if (!pool) return { status: 503, body: { ok: false, error: 'Ranking database unavailable', code: 'configuration', retryable: false } };
  try {
    const result = await sync({ pool, env });
    if (result.locked) return { status: 409, retryAfter: 30, body: { ok: false, error: 'Ranking sync already running', code: 'locked', retryable: true } };
    return { status: 200, body: { ok: true, rankings: result.results } };
  } catch (error) {
    const reasons = error instanceof AggregateError ? error.errors : [error];
    const known = reasons.filter(reason => reason instanceof RankingSyncError);
    const retryable = known.every(reason => reason.retryable);
    const retryAfter = Math.max(0, ...known.map(reason => reason.retryAfter));
    return { status: 503, retryAfter, body: {
      ok: false, error: 'Ranking sync failed', retryable,
      code: retryable ? 'sync_temporary' : 'sync_critical',
      causes: [...new Set(known.map(reason => reason.code))]
    } };
  }
}
