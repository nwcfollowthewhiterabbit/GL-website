#!/usr/bin/env python3
"""Compare public storefront HTML/JS to a separately built, reviewed release.

No authentication, redirects, external assets, dynamic execution or transactions.
Only check the fixed testing origin. Emit hashes and booleans, never page bodies.
"""
import argparse
import hashlib
import json
import re
from datetime import datetime, timezone
from html.parser import HTMLParser
from http.client import HTTPSConnection, HTTPException
from pathlib import Path

HOST = "testing.greenleafpacific.com"
PAGES = {
    "/": "home/index.html",
    "/account": "index.html",
    "/terms": "terms/index.html",
    "/payment-security": "payment-security/index.html",
    **{"/payment/" + status: "payment/index.html" for status in ("approved", "declined", "cancelled")},
}
LIMIT = 4 * 1024 * 1024


class Scripts(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths = set()
        self.unexpected = False
        self.structured = 0

    def handle_starttag(self, tag, attrs):
        if tag != "script":
            return
        a = dict(attrs)
        src = a.get("src", "")
        if not src and a.get("type") == "application/ld+json":
            self.structured += 1
        elif src and re.fullmatch(r"/(?:theme-init|assets/[a-zA-Z0-9_-]+)\.js", src):
            self.paths.add(src)
        else:
            self.unexpected = True


def fetch(path):
    conn = HTTPSConnection(HOST, timeout=15)
    try:
        conn.request("GET", path, headers={"User-Agent": "GreenLeafReleaseCheck/1"})
        with conn.getresponse() as response:
            body = response.read(LIMIT + 1)
            if response.status != 200 or len(body) > LIMIT:
                raise ValueError("response rejected")
            return body, {key.lower(): value for key, value in response.getheaders()}
    finally:
        conn.close()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def inspect(dist, read=fetch):
    checks, assets = {}, set()
    # Only the trusted build determines URLs to request. Never follow a live src.
    for path, relative in PAGES.items():
        row = checks[path] = {"passed": False}
        try:
            expected = (dist / relative).read_bytes()
            parser = Scripts()
            parser.feed(expected.decode("utf-8"))
            parser.close()
            assets.update(parser.paths)
            actual, headers = read(path)
            policy = headers.get("content-security-policy", "")
            directives = [" ".join(d.lower().split()) for d in policy.split(";")]
            script_policy = [d for d in directives if d.startswith("script-src ") or d == "script-src"]
            element_policy = [d for d in directives if d.startswith("script-src-elem ") or d == "script-src-elem"]
            attribute_policy = [d for d in directives if d.startswith("script-src-attr ") or d == "script-src-attr"]
            conditions = {
                "same_bytes": actual == expected,
                "html": headers.get("content-type", "").lower().split(";")[0] == "text/html",
                "expected_scripts": "/theme-init.js" in parser.paths and len(parser.paths) == 2 and not parser.unexpected,
                "same_origin_scripts": (script_policy == ["script-src 'self'"]
                                        and element_policy in ([], ["script-src-elem 'self'"])
                                        and attribute_policy in ([], ["script-src-attr 'none'"])),
                "no_framing": "frame-ancestors 'none'" in directives,
                "nosniff": headers.get("x-content-type-options", "").lower() == "nosniff",
                "hsts": bool(re.search(r"max-age=[1-9][0-9]*", headers.get("strict-transport-security", ""))),
            }
            if path.startswith("/payment/"):
                conditions["private_return"] = (
                    "no-store" in headers.get("cache-control", "").lower()
                    and headers.get("referrer-policy", "").lower() == "no-referrer"
                    and "noindex" in headers.get("x-robots-tag", "").lower()
                )
            row.update(expected=sha(expected), observed=sha(actual), scripts=sorted(parser.paths),
                       structured_data_blocks=parser.structured, csp_sha256=sha(policy.encode()),
                       checks=conditions, passed=all(conditions.values()))
        except (OSError, HTTPException, ValueError, RecursionError):
            row["error"] = "build_or_response_unavailable"
    for path in sorted(assets):
        row = checks[path] = {"passed": False}
        try:
            expected = (dist / path[1:]).read_bytes()
            actual, headers = read(path)
            mime = headers.get("content-type", "").split(";")[0].lower()
            row.update(expected=sha(expected), observed=sha(actual),
                       passed=bool(expected) and expected == actual and mime in ("application/javascript", "text/javascript"))
        except (OSError, HTTPException, ValueError):
            row["error"] = "build_or_response_unavailable"
    return dict(checked_utc=datetime.now(timezone.utc).isoformat(timespec="seconds"), host=HOST,
                scope="One public sample against a supplied build. Initial HTML, direct scripts and selected headers only.",
                passed=all(row["passed"] for row in checks.values()), resources=checks)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("dist", type=Path, help="Independent reviewed build directory")
    result = inspect(cli.parse_args().dist)
    print(json.dumps(result, indent=2, sort_keys=True))
    raise SystemExit(0 if result["passed"] else 1)
