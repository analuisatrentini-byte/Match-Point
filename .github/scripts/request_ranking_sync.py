"""Call the existing ranking sync API. Never log credentials, URL or response body."""
import datetime
import email.utils
import json
import http.client
import os
import random
import re
import time
import urllib.error
import urllib.parse
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None  # Never follow a redirect carrying a bearer token.


class SyncFailure(Exception):
    pass


def retry_after(value, now):
    if not value:
        return 0
    try:
        if value.isdecimal():
            return int(value)
        date = email.utils.parsedate_to_datetime(value)
        if date.tzinfo is None:
            return 0
        return max(0, (date - datetime.datetime.fromtimestamp(now(), datetime.timezone.utc)).total_seconds())
    except (TypeError, ValueError, OverflowError):
        return 0


def valid_result(payload):
    rows = payload.get("rankings") if isinstance(payload, dict) and payload.get("ok") is True else None
    return (
        isinstance(rows, list) and len(rows) == 2
        and all(isinstance(row, dict) and row.get("tour") in ("ATP", "WTA")
                and type(row.get("count")) is int and row["count"] > 0
                and isinstance(row.get("version"), str) and re.fullmatch(r"[0-9a-f]{64}", row["version"])
                and row.get("published") is True for row in rows)
        and {row["tour"] for row in rows} == {"ATP", "WTA"}
    )


def sync(url, token, *, opener=None, sleep=time.sleep, clock=time.monotonic, wall_clock=time.time,
         jitter=lambda: random.uniform(0, 3), log=print, attempts=4, budget=650, request_timeout=150):
    try:
        parsed = urllib.parse.urlsplit(url)
        safe_url = (parsed.scheme == "https" and bool(parsed.hostname) and not parsed.username
                    and not parsed.password and not parsed.fragment and not parsed.query
                    and parsed.path.rstrip("/") == "/rankings/sync")
    except ValueError:
        safe_url = False
    if not safe_url:
        raise SyncFailure("Missing or invalid HTTPS ranking sync URL (expected /rankings/sync)")
    if not token or len(token) < 32 or any(c.isspace() for c in token):
        raise SyncFailure("Missing or invalid ranking sync token configuration")
    opener = opener or urllib.request.build_opener(NoRedirect())
    deadline = clock() + budget
    for attempt in range(1, attempts + 1):
        remaining = deadline - clock()
        if remaining <= 0:
            raise SyncFailure("Ranking sync retry budget exceeded")
        status, hint, payload = None, 0, None
        try:
            request = urllib.request.Request(url, method="POST", headers={
                "Authorization": "Bearer " + token, "Accept": "application/json",
                "User-Agent": "MatchTime-ranking-sync/2"
            })
            with opener.open(request, timeout=min(request_timeout, remaining)) as response:
                status = response.status
                hint = retry_after(response.headers.get("Retry-After"), wall_clock)
                data = response.read(65537)
                if len(data) <= 65536:
                    try:
                        payload = json.loads(data)
                    except (ValueError, UnicodeError):
                        pass
        except urllib.error.HTTPError as error:
            status = error.code
            try:
                hint = retry_after(error.headers.get("Retry-After"), wall_clock)
                data = error.read(65537)
                if len(data) <= 65536:
                    try:
                        payload = json.loads(data)
                    except (ValueError, UnicodeError):
                        pass
            except (OSError, http.client.HTTPException):
                pass
            finally:
                error.close()
        except (urllib.error.URLError, TimeoutError, OSError, http.client.HTTPException):
            # A response can time out after HTTP 200 headers but before its
            # body is read. Retry the transport failure, not a malformed body.
            status = None  # Never log exception strings (may contain URLs).
        if status == 200:
            if not valid_result(payload):
                raise SyncFailure("HTTP 200 without verified publication of both ATP and WTA")
            for row in sorted(payload["rankings"], key=lambda row: row["tour"]):
                log(f'{row["tour"]}: published {row["count"]} rows, version={row["version"]}')
            return payload
        label = f"HTTP {status}" if status is not None else "network/timeout"
        # New backend explicitly labels critical errors. Legacy 503 and edge
        # 429/5xx get a bounded retry. A lock conflict means wait, not success.
        critical = isinstance(payload, dict) and payload.get("retryable") is False
        transient = status is None or status in (408, 409, 425, 429, 500, 502, 503, 504)
        log(f"attempt {attempt}/{attempts}: {label}; {'transient' if transient and not critical else 'critical'}")
        if critical or not transient or attempt == attempts:
            raise SyncFailure(f"Ranking sync failed: {label} (attempt {attempt})")
        delay = max(15 * (2 ** (attempt - 1)) + jitter(), hint)
        if clock() + delay >= deadline:
            raise SyncFailure(f"Ranking sync failed: {label}; Retry-After exceeds remaining budget")
        log(f"Retrying in {delay:.1f}s")
        sleep(delay)
    raise SyncFailure("Ranking sync exhausted retries")


if __name__ == "__main__":
    try:
        sync(os.environ.get("RANKING_SYNC_URL", ""), os.environ.get("RANKING_SYNC_TOKEN", ""))
    except SyncFailure as exc:
        print(f"::error::{exc}", flush=True)
        raise SystemExit(1)
