#!/usr/bin/env python3
"""Fetch the Bitili news intelligence RSS feed and store a static snapshot.

The homepage is served as a static site, so fetching this feed at build time
(rather than in the browser) avoids cross-origin restrictions and keeps the
news section fast. The stories are also rendered into index.html so search
engines can index them without running JavaScript. The page falls back to the
live feed when the snapshot is unavailable or out of date.

Run with --render-only to refresh index.html from the existing snapshot.
"""

import datetime
import email.utils
import html
import json
import pathlib
import re
import sys
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

FEED_URL = (
    "https://platform.bitili.com/api/v1/news-intelligence/rss.xml"
    "?period=7&minRelevance=50"
)
MAX_ITEMS = 15
ROOT = pathlib.Path(__file__).resolve().parent.parent
OUTPUT = ROOT / "data" / "news.json"
INDEX = ROOT / "index.html"
SITEMAP = ROOT / "sitemap.xml"
NEWS_BLOCK = re.compile(r"(<!-- news:start -->\n).*?(<!-- news:end -->)", re.S)

# Keep in sync with KINDS and topicsFor() in js/news.js.
KINDS = {
    "NEW_TOOL": "New tool",
    "SCIENTIFIC_DISCOVERY": "Research",
    "OPINION_ANALYSIS": "Analysis",
    "NEW_LEARNING": "Learning",
    "EVENT": "Event",
    "FACT": "Fact",
}
HIDDEN_TAGS = {"ai", "news"}
TAXONOMY_CODE = re.compile(r"^[A-Z0-9]+(_[A-Z0-9]+)+$")


def text(element, tag):
    child = element.find(tag)
    return (child.text or "").strip() if child is not None else ""


def fetch():
    request = urllib.request.Request(
        FEED_URL,
        headers={
            "Accept": "application/rss+xml, application/xml;q=0.9, */*;q=0.8",
            "User-Agent": "bitili-homepage/1.0 (+https://bitili.com)",
        },
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.read()


def parse(raw):
    root = ET.fromstring(raw)
    items = []
    for item in root.findall("./channel/item")[:MAX_ITEMS]:
        items.append(
            {
                "title": text(item, "title"),
                "link": text(item, "link"),
                "description": text(item, "description"),
                "pubDate": text(item, "pubDate"),
                "categories": [
                    (category.text or "").strip()
                    for category in item.findall("category")
                ],
            }
        )
    return [item for item in items if item["title"] and item["link"]]


def plain_text(value):
    without_tags = re.sub(r"<[^>]+>", " ", value or "")
    return re.sub(r"\s+", " ", html.unescape(without_tags)).strip()


def kind_for(categories):
    for category in categories:
        kind = KINDS.get((category or "").strip())
        if kind:
            return kind
    return ""


def topics_for(categories):
    topics = []
    for category in categories:
        category = (category or "").strip()
        if not category or len(category) > 32:
            continue
        if category in KINDS or TAXONOMY_CODE.match(category):
            continue
        if category.lower() in HIDDEN_TAGS:
            continue
        topics.append(category)
    return topics[:3]


def render_item(item):
    esc = html.escape
    link = item["link"]
    host = urllib.parse.urlparse(link).hostname or ""
    host = host[4:] if host.startswith("www.") else host

    try:
        published = email.utils.parsedate_to_datetime(item["pubDate"])
        date_html = '<time datetime="{}">{} {}</time>'.format(
            published.astimezone(datetime.timezone.utc).isoformat().replace("+00:00", "Z"),
            published.day,
            published.strftime("%b %Y"),
        )
    except (TypeError, ValueError):
        date_html = "<time>Recent</time>"

    kind = kind_for(item["categories"])
    kind_html = '<span class="signal-kind">{}</span>'.format(esc(kind)) if kind else ""
    description = plain_text(item["description"])
    desc_html = '<p class="signal-desc">{}</p>'.format(esc(description)) if description else ""
    topics = topics_for(item["categories"])
    tags_html = (
        '<span class="signal-tags">{}</span>'.format(
            "".join('<span class="signal-tag">{}</span>'.format(esc(t)) for t in topics)
        )
        if topics
        else ""
    )

    return (
        '<li class="signal"><a class="signal-link" href="{link}" target="_blank" rel="noopener noreferrer">'
        '<span class="signal-meta">{date}{kind}<span class="signal-source" title="{host}">{host}</span></span>'
        '<span class="signal-body"><h3 class="signal-title">{title}</h3>{desc}{tags}</span>'
        '<span class="signal-arrow" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M7 17L17 7M9 7h8v8"/></svg></span>'
        "</a></li>"
    ).format(
        link=esc(link),
        date=date_html,
        kind=kind_html,
        host=esc(host),
        title=esc(item["title"]),
        desc=desc_html,
        tags=tags_html,
    )


def render_index(items):
    """Write the stories into index.html between the news markers."""
    page = INDEX.read_text()
    if not NEWS_BLOCK.search(page):
        print("index.html has no news markers; skipping pre-render.")
        return False
    block = "".join(render_item(item) + "\n" for item in items[:MAX_ITEMS])
    updated = NEWS_BLOCK.sub(lambda m: m.group(1) + block + m.group(2), page, count=1)
    if updated == page:
        return False
    INDEX.write_text(updated)
    print(f"Rendered {min(len(items), MAX_ITEMS)} stories into {INDEX.name}")
    return True


def touch_sitemap():
    today = datetime.date.today().isoformat()
    sitemap = SITEMAP.read_text()
    updated = re.sub(r"<lastmod>[^<]*</lastmod>", f"<lastmod>{today}</lastmod>", sitemap, count=1)
    if updated != sitemap:
        SITEMAP.write_text(updated)


def main():
    if "--render-only" in sys.argv:
        items = json.loads(OUTPUT.read_text())["items"]
        if render_index(items):
            touch_sitemap()
        return

    items = parse(fetch())
    if not items:
        raise SystemExit("Feed returned no items; keeping the existing snapshot.")

    payload = {
        "generatedAt": datetime.datetime.now(datetime.timezone.utc)
        .isoformat(timespec="seconds")
        .replace("+00:00", "Z"),
        "source": FEED_URL,
        "items": items,
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n")
    print(f"Wrote {len(items)} stories to {OUTPUT}")
    if render_index(items):
        touch_sitemap()


if __name__ == "__main__":
    main()
