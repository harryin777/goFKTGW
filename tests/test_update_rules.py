import hashlib
import io
import json
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stderr
from email.message import Message
from email.utils import formatdate
from pathlib import Path
from unittest.mock import call, patch
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler

from scripts import update_rules as updater


def http_error(code, headers=None, reason="error", body=b""):
    message = Message()
    for key, value in (headers or {}).items():
        message[key] = value
    return HTTPError(updater.API, code, reason, message, io.BytesIO(body))


def release():
    assets = [
        {"name": name, "browser_download_url": f"{updater.UPSTREAM}/releases/download/v1/{name}"}
        for name in ("dlc.dat", "dlc.dat.sha256sum")
    ]
    return io.BytesIO(json.dumps({"tag_name": "v1", "assets": assets}).encode())


class DownloadTests(unittest.TestCase):
    def setUp(self):
        self.open = self.enterContext(patch.object(updater, "urlopen"))
        self.sleep = self.enterContext(patch.object(updater.time, "sleep"))
        self.enterContext(patch.object(updater.time, "time", return_value=1000))
        self.enterContext(patch.object(updater.time, "monotonic", return_value=0))
        self.enterContext(patch.dict(os.environ, {"GITHUB_TOKEN": "unit-test-token"}))
        self.log = self.enterContext(redirect_stderr(io.StringIO()))

    def test_auth_only_on_release_api_even_after_retry(self):
        data = b"valid download"
        checksum = hashlib.sha256(data).hexdigest().encode()
        self.open.side_effect = [
            http_error(403, reason="rate limit exceeded"), release(),
            TimeoutError(), io.BytesIO(data), io.BytesIO(checksum),
        ]
        self.assertEqual(updater.latest_release(), ("v1", data))
        self.assertEqual(self.sleep.call_args_list, [call(60), call(2)])
        requests = [c.args[0] for c in self.open.call_args_list]
        for req in requests[:2]:
            self.assertEqual(req.get_header("Authorization"), "Bearer unit-test-token")
        redirected = HTTPRedirectHandler().redirect_request(
            requests[0], None, 302, "", {}, "https://example.org/target"
        )
        for req in [redirected, *requests[2:]]:
            self.assertFalse(req.has_header("Authorization"))
        self.assertNotIn("unit-test-token", self.log.getvalue())

    def test_observe_server_delays(self):
        self.open.side_effect = [
            http_error(403, {"x-ratelimit-remaining": "0", "x-ratelimit-reset": "1030", "retry-after": "5"}),
            http_error(429, {"Retry-After": "17"}),
            http_error(503, {"Retry-After": formatdate(1040, usegmt=True)}),
            io.BytesIO(b"ok"),
        ]
        self.assertEqual(updater.download(updater.API, 480), b"ok")
        self.assertEqual(self.sleep.call_args_list, [call(31), call(17), call(40)])

    def test_secondary_limit_and_network_failures_are_bounded(self):
        self.open.side_effect = [
            http_error(403, body=b'{"message":"secondary rate limit"}'),
            http_error(429), ConnectionResetError(), http_error(502),
        ]
        with self.assertRaises(HTTPError):
            updater.download(updater.API, 480)
        self.assertEqual(self.sleep.call_args_list, [call(60), call(120), call(8)])
        self.assertEqual(self.open.call_count, 4)

    def test_no_early_retry_when_server_delay_exceeds_budget(self):
        self.open.side_effect = http_error(429, {"Retry-After": "900"})
        with self.assertRaisesRegex(TimeoutError, "budget"):
            updater.download(updater.API, 480)
        self.sleep.assert_not_called()
        self.open.assert_called_once()

    def test_truncated_response_retries_only_that_file(self):
        partial = io.BytesIO(b"sta")
        partial.headers = {"Content-Length": "5"}
        self.open.side_effect = [partial, io.BytesIO(b"start")]
        self.assertEqual(updater.download(updater.API, 480), b"start")
        self.sleep.assert_called_once_with(2)

    def test_permanent_errors_and_invalid_data_keep_previous_rules(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "rules.list"
            path.write_bytes(b"previous")
            cases = [
                (HTTPError, [http_error(403, reason="Forbidden")]),
                (HTTPError, [http_error(404)]),
                (TimeoutError, [TimeoutError()] * updater.MAX_ATTEMPTS),
                (ValueError, [release(), io.BytesIO(b"corrupt"), io.BytesIO(b"0" * 64)]),
            ]
            for error, responses in cases:
                with self.subTest(error=error), patch.object(sys, "argv", ["update", "--output", str(path)]):
                    self.open.side_effect = responses
                    with self.assertRaises(error):
                        updater.main()
                    self.assertEqual(path.read_bytes(), b"previous")
        self.assertEqual(self.sleep.call_args_list, [call(2), call(4), call(8)])

    def test_local_download_without_token_and_size_limit(self):
        del os.environ["GITHUB_TOKEN"]
        self.open.return_value = io.BytesIO(b"oversize")
        with self.assertRaisesRegex(ValueError, "size limit"):
            updater.download(updater.API, 480, limit=4)
        self.assertFalse(self.open.call_args.args[0].has_header("Authorization"))
        self.sleep.assert_not_called()
