"""Normalized fixed publisher feeds without accepting browser-controlled URLs."""

from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from hashlib import sha256
from html import unescape
import re
import urllib.request
from urllib.parse import urlsplit, urlunsplit, parse_qsl, urlencode
import xml.etree.ElementTree as ET
import json
from pathlib import Path

MAX_BYTES = 512 * 1024
MAX_AGE = 7 * 86400
# Loaded the fixed catalog shipped in this service's Docker build context.
SOURCES = tuple(
    json.loads(Path(__file__).with_name("news_catalog.json").read_text(encoding="utf-8"))
)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # Refused redirects rather than letting a publisher request reach an arbitrary destination.
        return None


def text(value, limit):
    # Removed markup and control characters; only plain publisher text was displayed.
    value = re.sub(r"<[^>]*>", " ", unescape(value or ""))
    return re.sub(r"\s+", " ", re.sub(r"[\x00-\x1f\x7f]", " ", value)).strip()[:limit]


def article_url(value, source):
    try:
        url = urlsplit(value)
        if (
            url.scheme != "https"
            or url.hostname not in source["hosts"]
            or url.username
            or url.password
            or url.port not in (None, 443)
        ):
            return None
        # Removed known tracking parameters before assigning stable bookmark identities.
        query = [
            (key, val)
            for key, val in parse_qsl(url.query)
            if not key.lower().startswith("utm_")
            and key.lower() not in ("guccounter", "guce_referrer", "guce_referrer_sig")
        ]
        return urlunsplit(("https", url.hostname, url.path, urlencode(query), ""))[:2000]
    except (ValueError, TypeError):
        return None


def topic(title, source):
    # Assigned transparent keyword categories without fabricating market sentiment or predictions.
    if source["id"] == "fed" or re.search(
        r"\b(inflation|economy|economic|interest rate|federal reserve|tariff|jobs|gdp|bank)\b",
        title,
        re.I,
    ):
        return "economy"
    if re.search(r"\b(retirement|mortgage|saving|pension|tax|credit card|consumer)\b", title, re.I):
        return "personal-finance"
    if re.search(r"\b(ai|tech|technology|chip|nvidia|apple|microsoft)\b", title, re.I):
        return "technology"
    return source.get("topic", "markets")


def parse_feed(data, source, now):
    # Rejected entities and excessive bytes before accepting RSS 2, RSS 1/RDF or Atom.
    if len(data) > MAX_BYTES or b"<!DOCTYPE" in data.upper() or b"<!ENTITY" in data.upper():
        raise ValueError("Unsupported feed")
    root = ET.fromstring(data)
    stories = []

    def children(item, name):
        return [child for child in item if child.tag.rsplit("}", 1)[-1] == name]

    def content(item, names):
        for name in names:
            for child in children(item, name):
                value = "".join(child.itertext()).strip()
                if value:
                    return value
        return ""

    for item in [n for n in root.iter() if n.tag.rsplit("}", 1)[-1] in ("item", "entry")][:60]:
        try:
            raw_date = content(item, ("pubDate", "published", "date", "updated"))
            try:
                date = parsedate_to_datetime(raw_date)
            except (ValueError, TypeError):
                date = datetime.fromisoformat(raw_date.replace("Z", "+00:00"))
            if date.tzinfo is None:
                date = date.replace(tzinfo=timezone.utc)
            age = now - date.timestamp()
            title = text(content(item, ("title",)), 240)
            link = content(item, ("link",))
            if not link:
                link = next(
                    (
                        c.get("href", "")
                        for c in children(item, "link")
                        if c.get("rel", "alternate") == "alternate"
                    ),
                    "",
                )
            url = article_url(link, source)
            if not title or not url or not -300 <= age <= MAX_AGE:
                continue
            stories.append(
                {
                    "id": sha256(url.encode()).hexdigest()[:24],
                    "title": title,
                    "url": url,
                    "published_at": date.astimezone(timezone.utc).isoformat(),
                    "source_id": source["id"],
                    "source": source["name"],
                    "topic": topic(title, source),
                }
            )
        except (ValueError, TypeError, OverflowError):
            continue
    return stories


def download(source):
    # Requested fixed RSS endpoints with bounded time, response size, and no user credentials.
    req = urllib.request.Request(
        source["url"],
        headers={
            "User-Agent": "FinApp/1.0 public financial news reader",
            "Accept": "application/rss+xml, application/xml, text/xml",
        },
    )
    with urllib.request.build_opener(NoRedirect()).open(req, timeout=6) as response:
        return response.read(MAX_BYTES + 1)
