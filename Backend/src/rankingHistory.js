// API Tennis get_standings is an official singles-ranking feed; it does not
// establish coverage of other modalities or an official publication timestamp.
// "unavailable" means no validated data adapter, not a zero-point ranking.
export function rankingCoverage(snapshotEnabled) {
  return {
    ok: true,
    provider: "API Tennis",
    officialPublicationDateAvailable: false,
    modalities: ["ATP", "WTA"].flatMap(tour => [
      { tour, kind: "singles", status: snapshotEnabled ? "snapshot_available" : "not_enabled" },
      ...["live", "doubles", "race", "points_breakdown", "official_history"].map(kind => ({
        tour, kind, status: "no_validated_source"
      })),
      { tour, kind: "observed_history", status: snapshotEnabled ? "prospective_only" : "not_enabled" }
    ])
  };
}

export async function rankingHistory(pool, params) {
  const tour = (params.get("tour") ?? "").toUpperCase();
  const playerKey = (params.get("player_key") ?? "").trim();
  const limit = Number(params.get("limit") ?? 52);
  if (!["ATP", "WTA"].includes(tour) || !playerKey || playerKey.length > 128 ||
      !Number.isSafeInteger(limit) || limit < 1 || limit > 104) {
    return { status: 400, body: { ok: false, code: "invalid_history_query" } };
  }
  // Bound the selected snapshots before scanning arrays. Include one older
  // observation to compute the first returned delta. Absences are explicit.
  const { rows } = await pool.query(`
    SELECT h.observed_at, h.version, entry.value ->> 'place' AS rank,
           entry.value ->> 'points' AS points
    FROM (
      SELECT observed_at, version, snapshot FROM ranking_snapshot_history
      WHERE tour=$1 ORDER BY observed_at DESC LIMIT $3
    ) AS h
    LEFT JOIN LATERAL (
      SELECT value FROM jsonb_array_elements(h.snapshot -> 'result') AS e(value)
      WHERE value ->> 'player_key' = $2 LIMIT 1
    ) AS entry ON true
    ORDER BY h.observed_at ASC`, [tour, playerKey, limit + 1]);
  const observations = rows.map((row, i) => {
    const prior = rows[i - 1];
    const rank = row.rank == null ? null : Number(row.rank);
    const points = row.points == null ? null : Number(row.points);
    return {
      observedAt: new Date(row.observed_at).toISOString(), version: row.version,
      rank, points,
      positionChange: rank != null && prior?.rank != null ? Number(prior.rank) - rank : null,
      pointsChange: points != null && prior?.points != null ? points - Number(prior.points) : null
    };
  }).slice(-limit);
  const coverage = await pool.query("SELECT min(observed_at) AS first_observed_at, max(observed_at) AS last_observed_at, count(*)::int AS snapshots FROM ranking_snapshot_history WHERE tour=$1", [tour]);
  const meta = coverage.rows[0];
  return { status: 200, body: {
    ok: true, tour, playerKey, source: "API Tennis", historyType: "observed_snapshots",
    officialPublicationDateAvailable: false, completeOfficialHistory: false,
    coverageStart: meta.first_observed_at, coverageEnd: meta.last_observed_at,
    capturedSnapshots: meta.snapshots, observations
  } };
}
