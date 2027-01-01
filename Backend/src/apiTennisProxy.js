import { WebSocket, WebSocketServer } from "ws";

const defaultRestBaseURL = "https://api.api-tennis.com/tennis/";
const defaultWebSocketURL = "wss://wss.api-tennis.com/live";

const proxyCache = new Map();
const inFlight = new Map();
const maxCacheEntries = 1000;
const proxyHits = new Map();
const webSocketServer = new WebSocketServer({ noServer: true });
const proxyMetrics = {
  requests: 0,
  upstreamRequests: 0,
  cacheHits: 0,
  staleFallbacks: 0,
  rateLimited: 0,
  failures: 0,
  websocketConnections: 0,
  websocketFailures: 0
};

const allowedMethods = new Set([
  "get_draw",
  "get_events",
  "get_fixtures",
  "get_H2H",
  "get_live_odds",
  "get_livescore",
  "get_odds",
  "get_players",
  "get_standings",
  "get_tournaments"
]);
const catalogMethods = new Set(["get_draw", "get_fixtures", "get_tournaments", "get_standings"]);

export const apiTennisDataPlaneContract = {
  schemaVersion: 1,
  restProxy: {
    path: "/tennis",
    allowedMethods: [...allowedMethods].sort(),
    secretPolicy: "server-side-api-key-only",
    cache: {
      liveSeconds: 5,
      currentFixturesSeconds: 15,
      fixturesSeconds: 300,
      rankingSeconds: 3600,
      staleFallbackSeconds: 900
    },
    rateLimit: {
      scope: "client-ip",
      defaultWindowMs: 60_000,
      defaultMax: 120
    }
  },
  websocket: {
    path: "/live",
    upstream: "api-tennis.websocket",
    secretPolicy: "server-side-api-key-only"
  },
  productionRequirements: [
    "API_TENNIS_KEY",
    "HTTPS backend URL configured in the app",
    "WSS backend URL configured in the app for live stream",
    "Redis/Postgres for durable production push and ingestion",
    "APNs credentials for remote push"
  ]
};

export function productionReadiness(env = process.env) {
  const apiKeyConfigured = Boolean(apiKey(env));
  const restProxyConfigured = Boolean(validURL(env.API_TENNIS_REST_URL ?? defaultRestBaseURL, ["https"]));
  const websocketConfigured = Boolean(validURL(env.API_TENNIS_WS_URL ?? defaultWebSocketURL, ["wss"]));
  const apnsConfigured = Boolean(env.APNS_KEY_PATH && env.APNS_KEY_ID && env.APNS_TEAM_ID);
  const postgresConfigured = Boolean(env.DATABASE_URL);
  const redisConfigured = Boolean(env.REDIS_URL);
  const ingesterEnabled = env.START_API_TENNIS_INGESTER === "true";

  return {
    apiTennis: {
      apiKeyConfigured,
      restProxyConfigured,
      websocketConfigured,
      ingesterEnabled
    },
    infrastructure: {
      apnsConfigured,
      postgresConfigured,
      redisConfigured
    },
    contract: {
      schemaVersion: apiTennisDataPlaneContract.schemaVersion,
      allowedMethodCount: allowedMethods.size,
      cacheEnabled: env.API_TENNIS_PROXY_CACHE_DISABLED !== "true",
      rateLimitEnabled: env.API_TENNIS_PROXY_RATE_LIMIT_DISABLED !== "true"
    },
    readyForLiveDataValidation: apiKeyConfigured && restProxyConfigured,
    readyForAlwaysOnLiveIngestion: apiKeyConfigured && websocketConfigured && ingesterEnabled,
    readyForProductionPush: apiKeyConfigured && websocketConfigured && ingesterEnabled && apnsConfigured && postgresConfigured && redisConfigured
  };
}

export function buildAPITennisURL(incomingURL, env = process.env) {
  const source = new URL(incomingURL, "http://match-point.local");
  const method = source.searchParams.get("method")?.trim() ?? "";
  if (!allowedMethods.has(method)) {
    throw httpError(400, "Unsupported API Tennis method");
  }

  if (method === "get_draw") {
    const query = source.searchParams;
    const allowed = new Set(["method","tournament_key","tournament_season","include_qualification","timezone","apikey"]);
    const fields = [...query.keys()].filter(k => k.toLowerCase() !== "apikey");
    if (fields.some(k => !allowed.has(k)) || new Set(fields).size !== fields.length ||
        !/^[0-9]{1,15}$/.test(query.get("tournament_key") ?? "") ||
        !/^(19|20|21)[0-9]{2}$/.test(query.get("tournament_season") ?? "") ||
        (query.has("include_qualification") && !/^[01]$/.test(query.get("include_qualification")))) {
      throw httpError(400, "Draw requires a unique tournament key and explicit season");
    }
  }
  const key = apiKey(env);
  if (!key) {
    throw httpError(503, "API_TENNIS_KEY is not configured");
  }

  const baseURL = env.API_TENNIS_REST_URL ?? defaultRestBaseURL;
  const target = validURL(baseURL, ["https"]);
  if (!target) {
    throw httpError(503, "API_TENNIS_REST_URL must be an https URL");
  }

  source.searchParams.forEach((value, name) => {
    if (name.toLowerCase() !== "apikey") {
      target.searchParams.append(name, value);
    }
  });
  target.searchParams.set("APIkey", key);
  return target;
}

export async function handleAPITennisProxy(request, response, { env = process.env, fetchImpl = fetch } = {}) {
  const target = buildAPITennisURL(request.url, env);
  proxyMetrics.requests += 1;

  if (!allowProxyRequest(request, env)) {
    proxyMetrics.rateLimited += 1;
    response.writeHead(429, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "retry-after": String(Math.ceil(proxyRateLimitWindowMs(env) / 1000))
    });
    response.end(JSON.stringify({ ok: false, error: "Too many API Tennis proxy requests" }));
    logProxyEvent("rate_limited", request, target, { statusCode: 429 });
    return;
  }

  const cacheKey = cacheKeyFor(target);
  const cached = getCached(cacheKey, env);
  if (cached?.fresh) {
    proxyMetrics.cacheHits += 1;
    writeCachedResponse(response, cached.entry, "HIT");
    logProxyEvent("cache_hit", request, target, { statusCode: cached.entry.status, ageMs: Date.now() - cached.entry.storedAt });
    return;
  }

  try {
    const upstream = await fetchSharedUpstream(target, cacheKey, env, fetchImpl);
    const { body, contentType, classification, retryAfter } = upstream;
    const emptyFixtures = classification === "empty";
    // A previously populated query becoming empty is not reliable evidence
    // that all of its matches disappeared. Keep the last populated snapshot.
    const previous = emptyFixtures && cacheEnabled(env) ? proxyCache.get(cacheKey) : undefined;
    const issue = emptyFixtures && (!previous || previous.emptyFixtures) ? undefined : classification;
    const issueHeaders = {
      ...(issue ? { "x-match-point-upstream-error": issue } : {}),
      ...((issue === "429" || upstream.status === 429) && retryAfter ? { "retry-after": retryAfter } : {})
    };

    if (upstream.ok && !issue && cacheEnabled(env)) {
      saveCached(cacheKey, {
        status: upstream.status,
        contentType,
        body,
        emptyFixtures,
        storedAt: Date.now()
      });
    } else if (issue || isFallbackStatus(upstream.status)) {
      const stale = getCached(cacheKey, env, { allowStale: true });
      if (stale?.entry) {
        proxyMetrics.staleFallbacks += 1;
        const reason = upstream.ok ? "upstream-payload" : "upstream-status";
        writeCachedResponse(response, stale.entry, "STALE", reason, issue ? issueHeaders : undefined);
        logProxyEvent("stale_fallback", request, target, {
          upstreamStatus: upstream.status,
          issue,
          statusCode: stale.entry.status
        });
        return;
      }
    }

    if (target.searchParams.get("method") === "get_draw" && issue) {
      response.writeHead(issue === "429" ? 429 : 502, {
        "content-type": "application/json", "cache-control": "no-store", ...issueHeaders
      });
      response.end(JSON.stringify({ok:false,code:"draw_unavailable"}));
      return;
    }
    const headers = {
      "content-type": contentType,
      "cache-control": issue || (upstream.catalog && !upstream.ok) ? "no-store" : cacheControlFor(target, env, emptyFixtures),
      "x-match-point-cache": "MISS",
      ...issueHeaders
    };
    response.writeHead(upstream.status, headers);
    response.end(body);
    logProxyEvent("upstream_response", request, target, { statusCode: upstream.status, issue });
  } catch (error) {
    const stale = getCached(cacheKey, env, { allowStale: true });
    if (stale?.entry) {
      proxyMetrics.staleFallbacks += 1;
      writeCachedResponse(response, stale.entry, "STALE", error.name === "AbortError" ? "timeout" : "error");
      logProxyEvent("stale_fallback", request, target, {
        reason: error.name === "AbortError" ? "timeout" : "error",
        statusCode: stale.entry.status
      });
      return;
    }
    proxyMetrics.failures += 1;
    if (error.name === "AbortError") {
      throw httpError(504, "API Tennis request timed out");
    }
    throw error;
  }
}

// API Tennis may encode an error inside a successful HTTP response. Inspect
// the envelope once per shared request, retaining the original response bytes.
// Only fixed labels can reach the headers and logs, never a provider message.
export function classifyCatalogResponse(method, status, body, target = null) {
  if (status === 429) return "429";
  if (status === 206) return "partial";
  if (status !== 200) return status >= 200 && status < 300 ? "invalid-response" : undefined;
  let payload;
  try { payload = JSON.parse(body); }
  catch { return "invalid-response"; }
  const rows = payload?.result;
  const code = (item) => item?.cod ?? item?.code;
  const rowError = Array.isArray(rows) && rows.find(row => row?.cod || row?.code);
  const codes = [code(payload), code(payload?.error), code(rows), code(rowError), payload?.error];
  if (codes.includes(1006) || codes.includes("1006")) return "1006";
  if (codes.includes(429) || codes.includes("429")) return "429";
  if (codes.some(value => value && value !== "0") || [0, "0", false, "false"].includes(payload?.success)) {
    return "provider-error";
  }
  for (const meta of [payload, payload?.meta, payload?.pagination]) {
    if (!meta) continue;
    if ([meta.partial, meta.truncated, meta.has_more, meta.hasMore].some(flag => [true, 1, "1", "true"].includes(flag)) ||
        (meta.next_page && !["0", "false"].includes(meta.next_page)) ||
        [false, 0, "0", "false"].includes(meta.complete) ||
        (["string", "number"].includes(typeof meta.total) && Number(meta.total) > (rows?.length ?? 0))) {
      return "partial";
    }
  }
  if (method === "get_draw") {
    if (payload?.success !== 1 || !rows || typeof rows !== "object" || Array.isArray(rows) ||
        !["draw_feed","reconstructed_from_results"].includes(rows.source) ||
        !rows.tournament || !String(rows.tournament.tournament_key ?? "").trim() ||
        !String(rows.tournament.tournament_season ?? "").trim() ||
        !Array.isArray(rows.brackets) || !rows.brackets.length) return "invalid-response";
    if (target && (String(rows.tournament.tournament_key) !== target.searchParams.get("tournament_key") ||
        String(rows.tournament.tournament_season) !== target.searchParams.get("tournament_season"))) return "invalid-response";
    if (!rows.brackets.every(b => typeof b?.stage === "string" &&
        typeof b.qualification === "boolean" && Array.isArray(b.rounds) &&
        b.rounds.every(r => typeof r?.round_name === "string" && Array.isArray(r.matches) &&
          r.matches.every(m => m && typeof m === "object" && !Array.isArray(m))))) return "invalid-response";
    return undefined;
  }
  // A season without fixtures can return just {"success":1}. Rankings and
  // tournaments do not use this representation and must have actual rows.
  if (method === "get_fixtures" && [1, "1"].includes(payload?.success) && Object.keys(payload).length === 1) return "empty";
  if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== "object" || Array.isArray(row))) {
    return "invalid-response";
  }
  if (!rows.length) return method === "get_fixtures" ? "empty" : "invalid-response";
}

function safeRetryAfter(value) {
  if (!value) return undefined;
  if (/^\d{1,10}$/.test(value)) return value;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toUTCString() === value ? value : undefined;
}

// Share the response bytes, not a consumable Response stream. A rejected
// request is always removed so reconnect/retry can start a fresh request.
async function fetchSharedUpstream(target, key, env, fetchImpl) {
  if (inFlight.has(key)) return inFlight.get(key);
  const work = (async () => {
    const controller = new AbortController();
    const timeoutMs = Number(env.API_TENNIS_PROXY_TIMEOUT_MS ?? 12_000);
    const timer = setTimeout(() => controller.abort(), Math.max(timeoutMs, 1_000));
    try {
      proxyMetrics.upstreamRequests += 1;
      const response = await fetchImpl(target, {
        method: "GET",
        headers: { accept: "application/json", "user-agent": "MatchTimeBackend/api-tennis-proxy" },
        signal: controller.signal
      });
      const body = await response.text();
      const method = target.searchParams.get("method")?.trim();
      const catalog = catalogMethods.has(method);
      const retryAfter = response.headers.get("retry-after");
      return { status: response.status, ok: response.ok,
        contentType: response.headers.get("content-type") ?? "application/json; charset=utf-8",
        catalog,
        classification: catalog ? classifyCatalogResponse(method, response.status, body, target) : undefined,
        retryAfter: catalog ? safeRetryAfter(retryAfter) : retryAfter,
        body };
    } finally {
      clearTimeout(timer);
    }
  })();
  inFlight.set(key, work);
  try { return await work; }
  finally { if (inFlight.get(key) === work) inFlight.delete(key); }
}

export function apiTennisProxyStats() {
  return {
    ...proxyMetrics,
    cacheEntries: proxyCache.size,
    rateLimitBuckets: proxyHits.size
  };
}

export function apiTennisWebSocketURL(env = process.env) {
  const target = validURL(env.API_TENNIS_WS_URL ?? defaultWebSocketURL, ["wss"]);
  return target?.toString();
}

export function buildAPITennisWebSocketURL(incomingURL, env = process.env) {
  const source = new URL(incomingURL, "http://match-point.local");
  const key = apiKey(env);
  if (!key) {
    throw httpError(503, "API_TENNIS_KEY is not configured");
  }

  const target = validURL(env.API_TENNIS_WS_URL ?? defaultWebSocketURL, ["wss"]);
  if (!target) {
    throw httpError(503, "API_TENNIS_WS_URL must be a wss URL");
  }

  source.searchParams.forEach((value, name) => {
    if (name.toLowerCase() !== "apikey") {
      target.searchParams.append(name, value);
    }
  });
  target.searchParams.set("APIkey", key);
  return target;
}

const validWebSocketCloseCodes = new Set([
  1000, 1001, 1002, 1003,
  1007, 1008, 1009, 1010, 1011, 1012, 1013, 1014
]);

export function normalizeAPITennisWebSocketClose(code, reason = "") {
  // Codes such as 1005 and 1006 describe a peer event; they cannot be sent in a close frame.
  const closeCode = Number.isInteger(code) &&
    (validWebSocketCloseCodes.has(code) || (code >= 3000 && code <= 4999))
    ? code
    : 1000;

  let byteLength = 0;
  const reasonCharacters = [];
  for (const character of String(reason)) {
    const characterLength = Buffer.byteLength(character);
    if (byteLength + characterLength > 123) break;
    reasonCharacters.push(character);
    byteLength += characterLength;
  }

  return { code: closeCode, reason: Buffer.from(reasonCharacters.join("")) };
}

export function handleAPITennisWebSocketUpgrade(request, socket, head, { env = process.env } = {}) {
  let target;
  try {
    target = buildAPITennisWebSocketURL(request.url, env);
  } catch (error) {
    proxyMetrics.websocketFailures += 1;
    writeUpgradeError(socket, error.statusCode ?? 500, error.message);
    return;
  }

  webSocketServer.handleUpgrade(request, socket, head, (client) => {
    proxyMetrics.websocketConnections += 1;
    const upstream = new WebSocket(target, {
      headers: {
        "user-agent": "MatchTimeBackend/api-tennis-websocket-proxy"
      }
    });
    const pendingClientMessages = [];

    const closeBoth = (code = 1000, reason = "") => {
      // Peer close events may report reserved status codes such as 1005/1006.
      // Those describe the close event and cannot be sent in a close frame.
      const normalized = normalizeAPITennisWebSocketClose(code, reason);
      if (client.readyState === WebSocket.OPEN || client.readyState === WebSocket.CONNECTING) {
        client.close(normalized.code, normalized.reason);
      }
      if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING) {
        upstream.close(normalized.code, normalized.reason);
      }
    };

    upstream.on("open", () => {
      for (const message of pendingClientMessages.splice(0)) {
        upstream.send(message.data, { binary: message.isBinary });
      }
    });

    client.on("message", (data, isBinary) => {
      if (upstream.readyState === WebSocket.OPEN) {
        upstream.send(data, { binary: isBinary });
      } else if (upstream.readyState === WebSocket.CONNECTING) {
        pendingClientMessages.push({ data, isBinary });
      }
    });

    upstream.on("message", (data, isBinary) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(data, { binary: isBinary });
      }
    });

    client.on("close", (code, reason) => closeBoth(code, reason));
    upstream.on("close", (code, reason) => closeBoth(code, reason));

    client.on("error", () => {
      proxyMetrics.websocketFailures += 1;
      closeBoth(1011, "client-error");
    });
    upstream.on("error", () => {
      proxyMetrics.websocketFailures += 1;
      closeBoth(1011, "upstream-error");
    });
  });
}

function writeUpgradeError(socket, statusCode, message) {
  const statusText = statusCode === 503 ? "Service Unavailable" : "Bad Request";
  const body = JSON.stringify({ ok: false, error: message });
  socket.write([
    `HTTP/1.1 ${statusCode} ${statusText}`,
    "content-type: application/json; charset=utf-8",
    `content-length: ${Buffer.byteLength(body)}`,
    "connection: close",
    "",
    body
  ].join("\r\n"));
  socket.destroy();
}

function cacheEnabled(env) {
  return env.API_TENNIS_PROXY_CACHE_DISABLED !== "true";
}

export function apiTennisCacheTTL(target, env = process.env, now = new Date()) {
  const method = target.searchParams.get("method") ?? "";
  switch (method) {
    case "get_livescore":
    case "get_live_odds":
      return Number(env.API_TENNIS_LIVE_CACHE_TTL_MS ?? 5_000);
    case "get_draw":
      // Brackets update when matches complete, with cache deduplication.
      return Number(env.API_TENNIS_DRAW_CACHE_TTL_MS ?? 60_000);
    case "get_fixtures":
      // A five-minute fixture cache can hide the final result after the match
      // disappears from get_livescore. Only recent dates need the shorter TTL.
      if (includesRecentFixtures(target, now)) {
        return Math.min(Number(env.API_TENNIS_FIXTURE_CACHE_TTL_MS ?? 300_000),
          Number(env.API_TENNIS_CURRENT_FIXTURE_CACHE_TTL_MS ?? 15_000));
      }
      return Number(env.API_TENNIS_FIXTURE_CACHE_TTL_MS ?? 300_000);
    case "get_H2H":
    case "get_odds":
      return Number(env.API_TENNIS_FIXTURE_CACHE_TTL_MS ?? 300_000);
    case "get_standings":
    case "get_players":
    case "get_tournaments":
    case "get_events":
      return Number(env.API_TENNIS_REFERENCE_CACHE_TTL_MS ?? 3_600_000);
    default:
      return 0;
  }
}

function includesRecentFixtures(target, now) {
  const start = target.searchParams.get("date_start");
  const stop = target.searchParams.get("date_stop");
  if (!start || !stop || !/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(stop)) return true;
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"
  });
  const today = formatter.format(now);
  // Subtract from the calendar date, not a local 24-hour interval across DST.
  const yesterday = new Date(Date.parse(`${today}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  return start <= today && stop >= yesterday;
}

function staleTtlMs(env) {
  return Number(env.API_TENNIS_STALE_FALLBACK_TTL_MS ?? 900_000);
}

function responseTtlMs(target, env, emptyFixtures) {
  const ttl = apiTennisCacheTTL(target, env);
  return emptyFixtures ? Math.min(ttl, 15_000) : ttl;
}

function getCached(cacheKey, env, options = {}) {
  if (!cacheEnabled(env)) return null;
  const entry = proxyCache.get(cacheKey);
  if (!entry) return null;
  const age = Date.now() - entry.storedAt;
  const ttl = responseTtlMs(new URL(cacheKey), env, entry.emptyFixtures);
  const fresh = age <= ttl;
  if (fresh) return { entry, fresh: true };
  if (options.allowStale && age <= ttl + staleTtlMs(env)) {
    return { entry, fresh: false };
  }
  return null;
}

function saveCached(cacheKey, entry) {
  if (!proxyCache.has(cacheKey) && proxyCache.size >= maxCacheEntries) {
    proxyCache.delete(proxyCache.keys().next().value);
  }
  const url = new URL(cacheKey);
  proxyCache.set(cacheKey, {
    ...entry,
    method: url.searchParams.get("method") ?? ""
  });
}

function writeCachedResponse(response, entry, cacheStatus, reason = "", issueHeaders = {}) {
  response.writeHead(entry.status, {
    "content-type": entry.contentType,
    "cache-control": "no-store",
    "x-match-point-cache": cacheStatus,
    ...(reason ? { "x-match-point-fallback": reason } : {}),
    ...issueHeaders
  });
  response.end(entry.body);
}

function cacheControlFor(target, env, emptyFixtures) {
  if (!cacheEnabled(env)) return "no-store";
  const ttlSeconds = Math.max(0, Math.floor(responseTtlMs(target, env, emptyFixtures) / 1000));
  return ttlSeconds > 0 ? `private, max-age=${ttlSeconds}` : "no-store";
}

function cacheKeyFor(target) {
  const copy = new URL(target.toString());
  copy.searchParams.delete("APIkey");
  copy.searchParams.sort();
  return copy.toString();
}

function isFallbackStatus(status) {
  return status === 429 || status >= 500;
}

function allowProxyRequest(request, env) {
  if (env.API_TENNIS_PROXY_RATE_LIMIT_DISABLED === "true") return true;
  const ip = clientIP(request);
  const now = Date.now();
  const windowMs = proxyRateLimitWindowMs(env);
  const max = Number(env.API_TENNIS_PROXY_RATE_LIMIT_MAX ?? 120);
  const cutoff = now - windowMs;
  const fresh = (proxyHits.get(ip) ?? []).filter((timestamp) => timestamp > cutoff);
  if (fresh.length >= max) {
    proxyHits.set(ip, fresh);
    return false;
  }
  fresh.push(now);
  proxyHits.set(ip, fresh);
  return true;
}

function proxyRateLimitWindowMs(env) {
  return Number(env.API_TENNIS_PROXY_RATE_LIMIT_WINDOW_MS ?? 60_000);
}

function clientIP(request) {
  const forwarded = request.headers?.["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.length > 0) {
    return forwarded.split(",")[0].trim();
  }
  return request.socket?.remoteAddress ?? "unknown";
}

function logProxyEvent(event, request, target, details = {}) {
  const method = target.searchParams.get("method") ?? "unknown";
  console.info(JSON.stringify({
    event,
    scope: "api-tennis-proxy",
    method,
    path: new URL(request.url, "http://match-point.local").pathname,
    ...details
  }));
}

function apiKey(env) {
  return (env.API_TENNIS_KEY ?? env.MATCH_POINT_API_TENNIS_KEY ?? "").trim();
}

function validURL(raw, allowedSchemes) {
  try {
    const url = new URL(raw);
    if (!allowedSchemes.includes(url.protocol.replace(":", ""))) return null;
    if (!url.hostname) return null;
    return url;
  } catch {
    return null;
  }
}

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
