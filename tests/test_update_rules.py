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


class SubscriptionRoutingTests(unittest.TestCase):
    """Check first-match routing even on a fresh install with no downloaded rules."""

    @classmethod
    def setUpClass(cls):
        text = (updater.ROOT / "sward_V2.conf").read_text(encoding="utf-8")
        section = text.split("[Rule]", 1)[1].split("[Host]", 1)[0]
        cls.rules = [s.strip() for s in section.splitlines() if s.strip() and not s.lstrip().startswith("#")]

    def pinned_policy(self, host):
        for rule in self.rules:
            kind, *args = rule.split(",")
            if kind in ("RULE-SET", "DOMAIN-SET", "GEOIP", "IP-ASN", "FINAL"):
                break
            if kind in ("DOMAIN", "DOMAIN-SUFFIX"):
                domain, policy = args
                if host == domain or (kind == "DOMAIN-SUFFIX" and host.endswith("." + domain)):
                    return policy
        return None

    def test_common_apps_do_not_require_a_download(self):
        hosts = """
            item.taobao.com img.alicdn.com m.alipay.com oss-cn-beijing.aliyuncs.com
            login.dingtalk.com www.goofish.com restapi.amap.com www.alipan.com
            wx.qpic.cn res.wx.qq.com cloud.tencent.com cos.ap-shanghai.myqcloud.com
            y.qq.com u.y.qq.com isure.stream.qqmusic.qq.com aqqmusic.tc.qq.com
            dl.stream.qqmusic.com y.gtimg.cn www.tencentmusic.com www.kugou.com
            music.163.com p1.music.126.net i0.hdslb.com img.360buyimg.com
            www.xiaohongshu.com www.meituan.com mobile.yangkeduo.com
            www.douyin.com v3.douyinvod.com p3.douyinpic.com api.amemv.com
            www.toutiao.com www.ixigua.com www.qishui.com www.dongchedi.com
            p3.douyin.byteimg.com sf3-ttcdn-tos.pstatp.com i.snssdk.com
            www.jianying.com open.feishu.cn www.doubao.com ark.cn-beijing.volces.com
            www.capcut.com www.larksuite.com www.coze.com www.trae.ai
        """
        for host in hosts.split():
            with self.subTest(host=host):
                self.assertEqual(self.pinned_policy(host), "DIRECT")

    def test_tiktok_wins_over_shared_domains_and_china_lists(self):
        hosts = """
            www.tiktok.com api.tiktokv.com v16.tiktokcdn.com www.tiktokshop.com
            tiktokstaticb.com api.tiktokvapp.com tiktokcdn-us.com byteoversea.com
            p16-tiktok-dm-sticker-sign-sg.ibyteimg.com p3-tt-ipv6.byteimg.com
            flv-l11.tiktokcdn.liveplay.myqcloud.com tiktok-debug.bytedance.com
            ttwebview.com
        """
        for host in hosts.split():
            with self.subTest(host=host):
                self.assertEqual(self.pinned_policy(host), "SA")

    def test_domain_boundaries_and_fallbacks(self):
        for host in ("notqq.com", "qq.com.example.org", "tiktok.com.example.org", "unlisted-example.cn"):
            with self.subTest(host=host):
                self.assertIsNone(self.pinned_policy(host))
        self.assertEqual(self.pinned_policy("chatgpt.com"), "GPT")
        self.assertEqual(self.pinned_policy("google.com"), "SA")
        self.assertEqual(self.pinned_policy("github.com"), "NOSA")
        self.assertEqual(self.pinned_policy("www.paypal.cn"), "DIRECT")
        self.assertEqual(self.pinned_policy("www.paypal.com"), "NOSA")
        ip_check = self.rules.index("GEOIP,CN,DIRECT,no-resolve")
        for rule in ("RULE-SET,", "DOMAIN-SET,"):
            self.assertLess(next(i for i, r in enumerate(self.rules) if r.startswith(rule)), ip_check)
        self.assertLess(ip_check, next(i for i, r in enumerate(self.rules) if r.startswith("IP-ASN,")))
        self.assertEqual(self.rules[-1], "FINAL,NOSA")
