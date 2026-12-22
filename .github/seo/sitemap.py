"""Generate fx-qud.com's public sitemap from the main branch's page history."""
from datetime import datetime, timezone
from functools import lru_cache
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import subprocess
import sys
import xml.etree.ElementTree as ET

HOST = "fx-qud.com"
SITE = "https://" + HOST
MAP = Path("sitemap.xml")
NS = "http://www.sitemaps.org/schemas/sitemap/0.9"
# Only public routes are eligible, even if a private URL is added to the XML by mistake.
PUBLIC = re.compile(
    r"/(?:ru/)?(?:about/|traders/tradermap/|owner/access/|privacy-policy/|"
    r"risk-disclosure/|disclaimer/|partnership/|industry/(?:skills/[a-z0-9-]+/)?)?"
)


def git(*args):
    return subprocess.check_output(["git", *args], encoding="utf-8")


def read_map(xml):
    root = ET.fromstring(xml)
    result = {}
    if root.tag != f"{{{NS}}}urlset" or not len(root):
        raise ValueError("Expected a non-empty sitemap")
    for entry in root:
        loc = entry.findtext(f"{{{NS}}}loc", "").strip()
        if (not loc.startswith(SITE + "/") or not PUBLIC.fullmatch(loc[len(SITE):])
                or loc in result or entry.tag != f"{{{NS}}}url"):
            raise ValueError("Unexpected or duplicate public URL: " + loc)
        result[loc] = entry.findtext(f"{{{NS}}}lastmod", "").strip()
    return result


def page_path(url):
    return url[len(SITE) + 1:] + "index.html"


class Content(HTMLParser):
    """Ignore presentation, tracking scripts and the common back-to-top footer."""
    def __init__(self, html):
        super().__init__()
        self.parts = []
        self.skip = None
        self.footer = False
        self.canonical = None
        self.noindex = False
        self.feed(html)
        self.close()

    def handle_starttag(self, tag, attrs):
        if self.skip:
            return
        a = dict(attrs)
        if tag == "footer":
            self.footer = True
        if tag == "style" or (tag == "script" and a.get("type") != "application/ld+json"):
            self.skip = tag
        elif tag == "meta":
            key = a.get("name") or a.get("property") or ""
            value = a.get("content") or ""
            if key.lower() in ("robots", "bingbot") and re.search(r"\b(noindex|none)\b", value, re.I):
                self.noindex = True
            if key in ("description", "robots", "bingbot") or key.startswith(("og:", "twitter:")):
                self.parts.append((key, value))
        elif tag == "link" and a.get("rel") in ("canonical", "alternate"):
            if a["rel"] == "canonical":
                self.canonical = a.get("href")
            self.parts.append((a["rel"], a.get("hreflang"), a.get("href")))
        elif tag == "a":
            href = a.get("href") or ""
            if href.startswith("mailto:") or (not self.footer and href != "#top"):
                self.parts.append(("link", href))
        elif tag in ("img", "source", "video") and not self.footer:
            self.parts.append((tag, a.get("src"), a.get("srcset"), a.get("alt")))

    def handle_endtag(self, tag):
        if tag == self.skip:
            self.skip = None
        if tag == "footer":
            self.footer = False

    def handle_data(self, text):
        if not self.skip and not self.footer and text.strip():
            self.parts.append(" ".join(text.split()))


@lru_cache(maxsize=256)
def signature(rev, path):
    raw = git("show", rev + ":" + path)
    if path.endswith(".js"):
        # The home pages load their legal dialog copy from script.core.js.
        return re.findall(r"^\s*(?:.*?\b)?(?:title|text|description|label):\s*['\"].*", raw, re.M)
    return Content(raw).parts


def modified(path):
    history = git("log", "--first-parent", "--format=%H %cI", "HEAD", "--", path).splitlines()
    if not history:
        raise ValueError("No published history for " + path)
    latest, date = history[0].split()
    current = signature(latest, path)
    for row in history[1:]:
        sha, stamp = row.split()
        # A previous version can be a deletion preceding a re-publication.
        if not git("ls-tree", sha, "--", path) or signature(sha, path) != current:
            break
        date = stamp
    if datetime.fromisoformat(date) > datetime.now(timezone.utc):
        raise ValueError("Future modification date for " + path)
    return date


def generate(urls):
    if git("rev-parse", "--is-shallow-repository").strip() != "false":
        raise RuntimeError("The full main branch history is required")
    result = {}
    for url in urls:
        path = page_path(url)
        content = Content(Path(path).read_text(encoding="utf-8"))
        if content.canonical != url or content.noindex:
            raise ValueError("Check canonical or noindex: " + url)
        dates = [modified(path)]
        if path in ("index.html", "ru/index.html"):
            dates.append(modified(str(Path(path).with_name("script.core.js"))))
        result[url] = max(dates, key=datetime.fromisoformat)
    return result


def render(pages):
    root = ET.Element("urlset", xmlns=NS)
    for url, stamp in pages.items():
        node = ET.SubElement(root, "url")
        ET.SubElement(node, "loc").text = url
        ET.SubElement(node, "lastmod").text = stamp
    ET.indent(root, space="  ")
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(root, encoding="unicode") + "\n"


def changed(old, new):
    return [url for url in dict.fromkeys([*new, *old]) if old.get(url) != new.get(url)]


def main():
    before, plan = sys.argv[1:]
    if not re.fullmatch("[a-f0-9]{40}", before):
        raise ValueError("Expected the previous main commit")
    old = read_map(git("show", before + ":sitemap.xml"))
    original = read_map(MAP.read_bytes())
    new = generate(original)
    # Include any unprocessed page from a concurrent push whose workflow was coalesced.
    pending = list(dict.fromkeys(changed(old, new) + changed(original, new)))
    MAP.write_text(render(new), encoding="utf-8")
    Path(plan).write_text(json.dumps(pending), encoding="utf-8")
    print(f"{len(new)} public pages, {len(pending)} changed URLs")
    for url in pending:
        print(new.get(url, "removed"), url)


if __name__ == "__main__":
    main()
