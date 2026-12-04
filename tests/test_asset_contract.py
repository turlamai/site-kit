"""Regression coverage for byte-exact kit sync checks."""
import pathlib
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
VERSION = (ROOT / "VERSION").read_text().strip()
STAMP = (
    f"/* site-kit v{VERSION} — generated from github.com/turlamai/site-kit; "
    "do not edit per-site. */\n"
).encode("utf-8")


class AssetContractTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.site = pathlib.Path(self.tmp.name)
        (self.site / "index.html").write_text(
            '<html data-kit-id="fixture" lang="en"><head>'
            '<link rel="stylesheet" href="family.css">'
            '<script src="family.js" defer></script></head><body>'
            '<h1 data-i18n="title">Example</h1>'
            '<script type="application/json" id="kit-i18n">'
            '{"zh":{"title":"示例"},"en":{"title":"Example"}}'
            '</script></body></html>', encoding="utf-8"
        )
        for name in ("family.css", "family.js"):
            (self.site / name).write_bytes(STAMP + (ROOT / "dist" / name).read_bytes())
        shutil.copytree(ROOT / "dist" / "fonts", self.site / "fonts")
        (self.site / "site-kit.version").write_bytes((VERSION + "\n").encode())

    def check(self):
        return subprocess.run(
            [sys.executable, str(ROOT / "check-site.py"), str(self.site), "fixture"],
            capture_output=True, text=True, encoding="utf-8",
        )

    def test_exact_assets_pass(self):
        result = self.check()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_stamped_but_modified_css_fails(self):
        with (self.site / "family.css").open("ab") as out:
            out.write(b"\n/* accidental local override */\n")
        result = self.check()
        self.assertEqual(result.returncode, 1)
        self.assertIn("family.css: differs", result.stdout)

    def test_missing_italic_font_fails(self):
        (self.site / "fonts" / "newsreader-latin-var-italic.woff2").unlink()
        result = self.check()
        self.assertEqual(result.returncode, 1)
        self.assertIn("newsreader-latin-var-italic.woff2 missing", result.stdout)

    def test_modified_font_fails(self):
        (self.site / "fonts" / "inter-latin-var.woff2").write_bytes(b"not a font")
        result = self.check()
        self.assertEqual(result.returncode, 1)
        self.assertIn("inter-latin-var.woff2: differs", result.stdout)

    def test_missing_version_marker_fails(self):
        (self.site / "site-kit.version").unlink()
        result = self.check()
        self.assertEqual(result.returncode, 1)
        self.assertIn("site-kit.version: missing or stale", result.stdout)


if __name__ == "__main__":
    unittest.main()
