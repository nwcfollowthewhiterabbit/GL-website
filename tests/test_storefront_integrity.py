import json
import tempfile
import unittest
from pathlib import Path

from scripts.check_storefront_integrity import PAGES, inspect


class IntegrityTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.dist = Path(folder.name)
        html = b'<script src="/theme-init.js"></script><script src="/assets/main.js"></script>'
        self.resources = {path: html for path in PAGES}
        self.resources.update({"/theme-init.js": b"theme()", "/assets/main.js": b"app()"})
        for path, data in self.resources.items():
            file = self.dist / PAGES.get(path, path[1:])
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(data)
        self.headers = {
            "content-security-policy": "script-src 'self'; frame-ancestors 'none'",
            "x-content-type-options": "nosniff", "strict-transport-security": "max-age=100",
            "referrer-policy": "no-referrer", "cache-control": "no-store", "x-robots-tag": "noindex"
        }

    def read(self, path):
        mime = "text/javascript" if path.endswith(".js") else "text/html"
        return self.resources[path], {**self.headers, "content-type": mime}

    def test_match_and_tampered_script(self):
        self.assertTrue(inspect(self.dist, self.read)["passed"])
        self.resources["/assets/main.js"] = b"private-marker"
        result = inspect(self.dist, self.read)
        self.assertFalse(result["passed"])
        self.assertNotIn("private-marker", json.dumps(result))

    def test_changed_page_never_supplies_request_targets(self):
        self.resources["/account"] += b'<script src="https://example.invalid/private-marker"></script>'
        result = inspect(self.dist, self.read)
        self.assertFalse(result["passed"])
        self.assertNotIn("private-marker", json.dumps(result))

    def test_testing_rejects_script_policy_overrides(self):
        original = self.headers["content-security-policy"]
        for extra in ("script-src-elem https://www.googletagmanager.com", "script-src 'self'",
                      "script-src-attr 'unsafe-inline'"):
            with self.subTest(extra=extra):
                self.headers["content-security-policy"] = original + "; " + extra
                self.assertFalse(inspect(self.dist, self.read)["passed"])

    def test_missing_headers_or_files_fail(self):
        del self.headers["referrer-policy"]
        self.assertFalse(inspect(self.dist, self.read)["passed"])
        (self.dist / "theme-init.js").unlink()
        self.assertFalse(inspect(self.dist, self.read)["resources"]["/theme-init.js"]["passed"])
