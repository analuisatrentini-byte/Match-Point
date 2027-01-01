import io
import json
import unittest
import urllib.error
from email.message import Message
from request_ranking_sync import sync, SyncFailure, retry_after

VALID = {"ok": True, "rankings": [{"tour": t, "count": 4, "version": "f"*64, "published": True} for t in ("ATP", "WTA")]}

class Reply(io.BytesIO):
    def __init__(self, data):
        super().__init__(json.dumps(data).encode())
        self.status = 200
        self.headers = Message()

class InterruptedReply(Reply):
    def read(self, size=-1):
        raise TimeoutError("body interrupted")


class Opener:
    def __init__(self, entries):
        self.entries = list(entries)
        self.calls = 0
    def open(self, request, timeout):
        self.calls += 1
        entry = self.entries.pop(0)
        if isinstance(entry, Exception):
            raise entry
        if isinstance(entry, Reply):
            return entry
        if isinstance(entry, tuple):
            code, retry, body = entry
            headers = Message()
            if retry:
                headers["Retry-After"] = str(retry)
            raise urllib.error.HTTPError(request.full_url, code, "failure", headers, io.BytesIO(json.dumps(body).encode()))
        return Reply(entry)

class TestRunner(unittest.TestCase):
    def run_sync(self, entries, **kwargs):
        opener = Opener(entries)
        delays = []
        result = sync("https://test.invalid/rankings/sync", "a"*48,
                      opener=opener, sleep=delays.append, jitter=lambda: 0, log=lambda _: None, **kwargs)
        return result, opener.calls, delays

    def test_429_and_503_recover(self):
        result, calls, delays = self.run_sync([(429, 21, {}), (503, None, {}), VALID])
        self.assertEqual((result, calls, delays), (VALID, 3, [21, 30]))

    def test_timeout_and_lock_recover(self):
        _, calls, delays = self.run_sync([TimeoutError("secret"), (409, 30, {}), VALID])
        self.assertEqual((calls, delays), (3, [15, 30]))

    def test_body_timeout_after_200_retries(self):
        _, calls, delays = self.run_sync([InterruptedReply(VALID), VALID])
        self.assertEqual((calls, delays), (2, [15]))

    def test_no_false_success(self):
        for payload in ({}, {"ok": True, "rankings": []}, {"ok": True, "rankings": [VALID["rankings"][0]]},
                        {"ok": True, "rankings": [dict(VALID["rankings"][0], published=False), VALID["rankings"][1]]}):
            with self.assertRaises(SyncFailure):
                self.run_sync([payload])

    def test_critical_fail_without_retry(self):
        for entry in [(401, 0, {}), (403, 0, {}), (503, 0, {"retryable": False}), (302, 0, {})]:
            with self.assertRaises(SyncFailure):
                self.run_sync([entry])

    def test_exhaustion(self):
        with self.assertRaisesRegex(SyncFailure, "attempt 4"):
            self.run_sync([(429, 1, {})]*4)
        with self.assertRaisesRegex(SyncFailure, "exceeds remaining budget"):
            self.run_sync([(429, 1000, {})], budget=30)

    def test_configuration_and_retry_after(self):
        with self.assertRaises(SyncFailure):
            sync("http://test.invalid/rankings/sync", "a"*48)
        with self.assertRaises(SyncFailure):
            sync("https://test.invalid/rankings/sync", "")
        self.assertEqual(retry_after("Thu, 01 Jan 1970 00:00:30 GMT", lambda: 10), 20)

if __name__ == "__main__":
    unittest.main()
