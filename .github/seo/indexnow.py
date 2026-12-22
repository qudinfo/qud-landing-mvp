"""Verify the live release, then notify IndexNow once for its public changes."""
import argparse
from collections import Counter
import json
from pathlib import Path
import re
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from sitemap import Content, HOST, SITE, MAP, PUBLIC, page_path, read_map

ENDPOINT = "https://api.indexnow.org/indexnow"


def site_key():
    files = [p for p in Path(".").glob("*.txt") if re.fullmatch("[a-f0-9]{32}", p.stem)]
    if len(files) != 1 or files[0].read_bytes() != files[0].stem.encode():
        raise ValueError("Check the IndexNow key file")
    return files[0].stem


def fetch(url):
    headers = {"User-Agent": "QUD-Publication-Check/1.0", "Accept": "text/html" if url.endswith("/") else "*/*"}
    with urlopen(Request(url, headers=headers), timeout=15) as r:
        if r.status != 200 or r.geturl() != url:
            raise ValueError("Unexpected status or redirect")
        return r.read()


def comparable(data):
    # Cloudflare masks contact mailto links and inserts its decoder at the edge.
    data = re.sub(rb'<script [^>]*src="/cdn-cgi/[^"]*/email-decode\.min\.js"></script>', b'', data)
    return re.sub(rb'<a href="(?:mailto:|/cdn-cgi/l/email-protection#)[^"]*">.*?</a>',
                  b'<contact>', data)


def same_page(url, actual, expected):
    # HTML delivered by an edge can include extra analytics and security scripts.
    if comparable(actual) == comparable(expected):
        return True
    live = Content(comparable(actual).decode("utf-8-sig"))
    source = Content(comparable(expected).decode("utf-8-sig"))
    return live.canonical == url and not live.noindex and live.parts == source.parts


def verify(urls, key):
    pages = read_map(MAP.read_bytes())
    checks = {"sitemap.xml": (SITE + "/sitemap.xml", MAP.read_bytes()),
              "key file": (SITE + "/" + key + ".txt", key.encode())}
    for url in urls:
        if not url.startswith(SITE + "/") or not PUBLIC.fullmatch(url[len(SITE):]):
            raise ValueError("Unexpected URL")
        checks[url] = (url, Path(page_path(url)).read_bytes() if url in pages else None)
        if url in pages and page_path(url) in ("index.html", "ru/index.html"):
            js = url + "script.core.js" + ("?v=ru-parity" if url == SITE + "/ru/" else "")
            checks[js] = (js, Path(page_path(url)).with_name("script.core.js").read_bytes())
    for attempt in range(35):
        reasons = Counter()
        for label, (url, expected) in list(checks.items()):
            # Wait for the new map before requesting the pages from this release.
            if label != "sitemap.xml" and "sitemap.xml" in checks:
                break
            try:
                actual = fetch(url)
            except HTTPError as exc:
                if expected is None and exc.code in (404, 410):
                    del checks[label]
                else:
                    reasons[f"HTTP {exc.code}"] += 1
            except ValueError:
                reasons["unexpected response or redirect"] += 1
            except (OSError, URLError) as exc:
                reasons[type(exc).__name__] += 1
            else:
                if expected is not None and actual == expected:
                    del checks[label]
                elif url in pages and same_page(url, actual, expected):
                    del checks[label]
                    if comparable(actual) != comparable(expected):
                        print("Verified page content despite HTML formatting or script differences:", label)
                else:
                    reasons["different content" if expected else "still online"] += 1
        if not checks:
            print(f"Verified sitemap, key and {len(urls)} public URLs on {HOST}")
            return
        print("Waiting for publication:", len(checks), "pending, including", next(iter(checks)), dict(reasons), flush=True)
        if attempt < 34:
            time.sleep(15)
    raise RuntimeError("Publication check failed: " + ", ".join(checks))


def submit(urls, key):
    body = json.dumps({"host": HOST, "key": key, "urlList": urls}).encode()
    request = Request(ENDPOINT, data=body, headers={"Content-Type": "application/json; charset=utf-8"})
    try:
        with urlopen(request, timeout=30) as response:
            status = response.status
    except HTTPError as exc:
        raise RuntimeError(f"IndexNow HTTP {exc.code}") from None
    if status not in (200, 202):
        raise RuntimeError(f"Unexpected IndexNow response: {status}")
    print(f"IndexNow HTTP {status} for {len(urls)} URLs" +
          (" (key verification pending)" if status == 202 else ""))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("plan", type=Path)
    parser.add_argument("--submit", action="store_true")
    args = parser.parse_args()
    urls = json.loads(args.plan.read_text(encoding="utf-8"))
    if urls:
        key = site_key()
        verify(urls, key)
        if args.submit:
            submit(urls, key)
    else:
        print("No changes to notify")
