import importlib.util
from pathlib import Path
import unittest
from urllib.error import HTTPError, URLError

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("drift", ROOT / "scripts" / "audit-deployed.py")
drift = importlib.util.module_from_spec(spec)
spec.loader.exec_module(drift)


class DeployedAuditTests(unittest.TestCase):
    def setUp(self):
        self.version, self.assets = drift.expected_assets(ROOT)
        self.site = {"repo": "example/site", "url": "https://example.test"}
        self.remote = {f"https://example.test/{name}": data for name, data in self.assets.items()}

    def run_audit(self, fetch=None):
        return drift.audit([self.site], self.assets, fetch or self.remote.__getitem__)

    def test_exact_distribution_including_all_fonts(self):
        self.assertEqual(self.assets["site-kit.version"], (self.version + "\n").encode())
        self.assertTrue(self.assets["family.js"].startswith(f"/* site-kit v{self.version} ".encode()))
        self.assertEqual({n for n in self.assets if n.startswith("fonts/")},
                         {"fonts/" + p.name for p in (ROOT / "dist/fonts").glob("*.woff2")})
        self.assertEqual(self.run_audit()["verified"], ["example/site"])

    def test_stale_stamp_and_marker_are_drift(self):
        for name in ("family.css", "site-kit.version"):
            self.remote[f"https://example.test/{name}"] = self.assets[name].replace(
                self.version.encode(), b"0.0.0", 1)
        result = self.run_audit()
        self.assertEqual(len(result["drift"]), 2)
        self.assertFalse(result["verified"])

    def test_modified_font_is_drift(self):
        font = next(n for n in self.assets if n.startswith("fonts/"))
        self.remote[f"https://example.test/{font}"] += b"corrupt"
        self.assertEqual(len(self.run_audit()["drift"]), 1)

    def test_edge_block_is_not_a_pass_or_drift(self):
        def fetch(url):
            if url.endswith("family.css"):
                raise HTTPError(url, 403, "Forbidden", None, None)
            return self.remote[url]
        result = self.run_audit(fetch)
        self.assertEqual(len(result["blocked"]), 1)
        self.assertFalse(result["drift"])
        self.assertFalse(result["verified"])
        self.assertNotIn("All applicable sites match", drift.report(self.version, result))

    def test_missing_asset_is_drift_and_timeout_is_unverified(self):
        def fetch(url):
            if url.endswith("family.js"):
                raise HTTPError(url, 404, "Not Found", None, None)
            if url.endswith("family.css"):
                raise URLError("timeout")
            return self.remote[url]
        result = self.run_audit(fetch)
        self.assertEqual(len(result["drift"]), 1)
        self.assertEqual(len(result["blocked"]), 1)
        self.assertFalse(result["verified"])

    def test_exempt_site_not_contacted(self):
        result = drift.audit([{**self.site, "kit": False}], self.assets,
                             lambda url: self.fail("unexpected network access"))
        self.assertEqual(result["skipped"], ["example/site"])
        self.assertFalse(result["verified"])
