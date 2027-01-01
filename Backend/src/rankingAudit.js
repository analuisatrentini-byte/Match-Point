// Offline comparison only. Pass an independently authorized reference; never
// fetch a protected site, infer an identifier, or alter published standings.
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
function day(value) {
  if (!datePattern.test(value ?? '')) throw new TypeError('Publication date must be YYYY-MM-DD');
  const date = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== value) throw new TypeError('Invalid publication date');
  return date;
}
function nameKey(name) {
  return name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean).sort().join(' ');
}
function number(value) {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+$/.test(value))) throw new TypeError('Invalid ranking number');
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0) throw new TypeError('Invalid ranking number');
  return n;
}
function normalized(rows, provider, tour) {
  if (!Array.isArray(rows) || !rows.length) throw new TypeError('Nonempty ranking rows required');
  const ids = new Set();
  return rows.map(r => {
    const name = provider ? r?.player : r?.name;
    const rawId = provider ? r?.player_key : r?.providerPlayerKey;
    const id = rawId == null ? null : String(rawId).trim();
    if (typeof name !== 'string' || !name.trim() || (provider && (!id || r?.league?.toUpperCase() !== tour))) throw new TypeError('Invalid ranking identity');
    if (id && ids.has(id)) throw new TypeError('Duplicate player key');
    if (id) ids.add(id);
    const rank = number(provider ? r.place : r.rank), points = number(r.points);
    if (!rank) throw new TypeError('Invalid rank');
    return { name, id, rank, points, nameKey: nameKey(name) };
  });
}

export function auditRankingComparison({ tour, officialPublicationDate, providerPublicationDate = null, providerObservedAt, officialRows, providerRows }) {
  if (!['ATP','WTA'].includes(tour)) throw new TypeError('Invalid tour');
  const officialDay = day(officialPublicationDate);
  const observed = new Date(providerObservedAt);
  if (!Number.isFinite(observed.getTime()) || observed < officialDay) throw new TypeError('Invalid provider observation date');
  const samePublication = providerPublicationDate === null ? null : day(providerPublicationDate).getTime() === officialDay.getTime();
  // No claim of official equivalence when the provider omits the week.
  const reference = normalized(officialRows, false, tour);
  const feed = normalized(providerRows, true, tour);
  const byID = new Map(feed.map(r => [r.id, r]));
  const byName = new Map();
  const refNameCount = new Map();
  for (const r of feed) byName.set(r.nameKey, [...(byName.get(r.nameKey) ?? []), r]);
  for (const r of reference) refNameCount.set(r.nameKey, (refNameCount.get(r.nameKey) ?? 0) + 1);
  const used = new Set(), differences = [], unresolved = [];
  let mappedMatches = 0, uniqueNameMatches = 0;
  // Explicit mappings take precedence; normalized names are candidates, not
  // proof of identity. Ambiguous names are never auto-matched.
  const sorted = [...reference].sort((a,b) => Number(Boolean(b.id))-Number(Boolean(a.id)));
  for (const r of sorted) {
    const candidates = byName.get(r.nameKey) ?? [];
    const match = r.id ? byID.get(r.id) : candidates.length === 1 && refNameCount.get(r.nameKey) === 1 ? candidates[0] : null;
    if (!match || used.has(match.id)) {
      unresolved.push({ name: r.name, rank: r.rank, points: r.points, reason: r.id ? 'unmatched_mapped_id' : 'unmatched_or_ambiguous_name' });
      continue;
    }
    used.add(match.id);
    if (r.rank !== match.rank || r.points !== match.points) differences.push({
      name: r.name, providerPlayerKey: match.id, matchMethod: r.id ? 'mapped_id' : 'unique_normalized_name',
      officialRank: r.rank, providerRank: match.rank, officialPoints: r.points, providerPoints: match.points
    });
    else if (r.id) mappedMatches++; else uniqueNameMatches++;
  }
  function counts(rows) {
    const out = new Map();
    for (const row of rows) {
      const key = row.rank + ':' + row.points;
      out.set(key, (out.get(key) ?? 0) + 1);
    }
    return out;
  }
  const expected = counts(reference), actual = counts(feed);
  const pairDifferences = [...new Set([...expected.keys(), ...actual.keys()])].flatMap(key => {
    const [rank, points] = key.split(':').map(Number);
    const officialCount = expected.get(key) ?? 0, providerCount = actual.get(key) ?? 0;
    return officialCount === providerCount ? [] : [{ rank, points, officialCount, providerCount }];
  });
  return {
    tour, officialPublicationDate, providerPublicationDate, providerObservedAt,
    officialCount: reference.length, providerCount: feed.length, samePublication,
    mappedMatches, uniqueNameMatches, differences, unresolved,
    unmatchedProviderCount: feed.length-used.size, pairDifferences,
    fullyVerified: samePublication === true && mappedMatches === reference.length && reference.length === feed.length && differences.length === 0 && pairDifferences.length === 0
  };
}

// Reconcile only explicitly counted items from an authorized player's breakdown.
// A missing count/expiry flag is a lack of evidence, not a zero. This is not a
// reconstruction of ATP/WTA selection, penalty, replacement or Race rules.
export function reconcilePointsBreakdown({ publicationDate, totalPoints, items, adjustments = [] }) {
  const publication = day(publicationDate);
  if (!Array.isArray(items) || !items.length || !Array.isArray(adjustments)) throw new TypeError('Complete breakdown required');
  const total = number(totalPoints);
  const seen = new Set();
  let countedPoints = 0;
  const expiring = [];
  for (const entry of items) {
    const id = entry?.editionKey;
    if (typeof id !== 'string' || !id.trim() || seen.has(id) || typeof entry.counted !== 'boolean') throw new TypeError('Ambiguous breakdown item');
    seen.add(id);
    const points = number(entry.points);
    if (!entry.counted) continue;
    const expiry = day(entry.expiryDate);
    if (expiry <= publication) throw new TypeError('Counted item already expired');
    countedPoints += points;
    if (!Number.isSafeInteger(countedPoints)) throw new TypeError('Breakdown total overflow');
    expiring.push({ editionKey:id, expiryDate:entry.expiryDate, points });
  }
  let adjustmentPoints = 0;
  for (const item of adjustments) {
    if (typeof item?.key !== 'string' || !item.key || seen.has(item.key) || !Number.isSafeInteger(item.points)) throw new TypeError('Ambiguous adjustment');
    seen.add(item.key);
    adjustmentPoints += item.points;
    if (!Number.isSafeInteger(adjustmentPoints)) throw new TypeError('Breakdown total overflow');
  }
  const computedTotal = countedPoints + adjustmentPoints;
  if (!Number.isSafeInteger(computedTotal) || computedTotal < 0) throw new TypeError('Invalid derived total');
  return { publicationDate, totalPoints:total, countedPoints, adjustmentPoints, computedTotal,
    matches:computedTotal === total, difference:computedTotal-total,
    // Gross expiring counted points, not a forecast of net points lost.
    expiringCountedItems:expiring.sort((a,b)=>a.expiryDate.localeCompare(b.expiryDate) || a.editionKey.localeCompare(b.editionKey)) };
}
