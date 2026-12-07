#!/usr/bin/env python3
"""
4khdhub_scrape.py - resolver for 4khdhub.one, kept in sync with the TS port.

Chain: detail page -> /greenmotors.club/?id=<b64> -> nested-b64 peel
       -> hubcloud.mov/drive/<id> -> per-server anchor -> final file URL

Usage:
  python 4khdhub_scrape.py https://4khdhub.one/movie/693134/
  python 4khdhub_scrape.py -s "dune part two" --limit 3

NOTE: this is the reference implementation invoked by hand. The website's
downloads pipeline runs the TypeScript port in src/lib/4khdhub.ts (a
Cloudflare Worker cannot spawn Python) — keep the two in sync. The port serves
file URLs through /api/download-file because the file host only answers a
4khdhub.one / vidvault.to-style referrer.
"""

import argparse
import base64
import json
import re
import sys
import threading
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

BASE = "https://4khdhub.one"
UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)

HEADERS = {
    "User-Agent": UA,
    "Accept": "text/html,application/json,*/*",
    "Accept-Language": "en-US,en;q=0.9",
    "Referer": BASE + "/",
}

RE_H1 = re.compile(r'<h1[^>]*class="[^"]*page-title[^"]*"[^>]*>(.*?)</h1>', re.S)
RE_FILE_TITLE = re.compile(r'<div[^>]+class="[^"]*file-title[^"]*"[^>]*>(.*?)</div>', re.S)
RE_BADGE = re.compile(r'<span[^>]+class="[^"]*badge[^"]*"[^>]*>(.*?)</span>', re.S)
RE_FMT = re.compile(
    r'<span[^>]+class="[^"]*(?:format-label|format-source)[^"]*"[^>]*>(.*?)</span>',
    re.S,
)
RE_GW_BTN = re.compile(
    r'<a[^>]+href="([^"]*\/greenmotors\.club\/\?id=[^"]+)"[^>]*>(.*?)</a>', re.S
)

PRINT_LOCK = threading.Lock()
WRITE_LOCK = threading.Lock()
COUNT_HEADERS_RE = re.compile(r'content-length:\s*(\d+)', re.I)


def log(msg):
    with PRINT_LOCK:
        print(msg, flush=True)


def http(url, method="GET", body=None, retries=4, timeout=20, backoff=1.1):
    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(url, method=method, headers=HEADERS)
            if body is not None:
                req.data = body.encode() if isinstance(body, str) else body
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.getcode(), r.read().decode("utf-8", "replace"), r.url
        except urllib.error.HTTPError as e:
            body_text = ""
            try:
                body_text = e.read().decode("utf-8", "replace")
            except Exception:
                pass
            if e.code < 500 and e.code != 429:
                return e.code, body_text, e.url
            if attempt == retries:
                return e.code, body_text, e.url
        except Exception:
            if attempt == retries:
                return None, "", url
        time.sleep(backoff * attempt + 0.3)
    return None, "", url


def b64_try(s):
    raw = urllib.parse.unquote(s.strip()).replace(" ", "+")
    raw += "=" * (-len(raw) % 4)
    try:
        return base64.b64decode(raw, validate=False).decode("utf-8", "strict")
    except Exception:
        return None


def peel(blob, max_layers=12):
    cur = blob.strip().replace("\\/", "/")
    for _ in range(max_layers):
        nxt = b64_try(cur)
        if nxt is None:
            return None
        cur = nxt.strip()
        if cur.startswith("http"):
            return cur
        if not re.fullmatch(r"[A-Za-z0-9+/=_-]+", cur):
            return None
    return cur if cur.startswith("http") else None


def gateway_id_from_url(url):
    try:
        parsed = urllib.parse.urlparse(url)
        params = urllib.parse.parse_qs(parsed.query)
        if "id" in params and params["id"]:
            return params["id"][0]
    except Exception:
        pass
    m = re.search(r"[?&]id=([A-Za-z0-9+/=%_-]+)", url)
    return m.group(1) if m else None


def unwrap_gateway(gateway_url):
    status, body, final_url = http(gateway_url, retries=3)
    if not body:
        return None
    m = re.search(r"s\('o','([^']+)'", body) or re.search(
        r"localStorage\.setItem\(\s*'o'\s*,\s*'([^']+)'", body
    )
    if m:
        hub = peel(m.group(1))
        if hub:
            return hub
    gate_id = gateway_id_from_url(final_url)
    return peel(gate_id) if gate_id else None


HUB_HOSTS = (
    "hubcloud.mov",
    "hubcloud.one",
    "hubcloud.foo",
    "hubcloud.dad",
    "hubcloud.cyou",
    "hubcloud.today",
)


def hub_anchors(drive_url):
    status, body, final_url = http(drive_url, retries=2)
    if not body:
        return []
    anchors = []
    seen = set()
    for m in re.finditer(r'<a[^>]+href="([^"]+)"[^>]*>(.*?)</a>', body, re.S):
        href = m.group(1)
        if not href or href in seen:
            continue
        seen.add(href)
        label = re.sub(r"<[^>]+>", " ", m.group(2)).strip()
        dl_match = re.search(r"Download\s*\[([^\]]+)\]", label, re.I)
        dl_label = dl_match.group(1).strip() if dl_match else "unknown"
        anchors.append((dl_label, urllib.parse.urljoin(final_url, href)))
    if anchors:
        return anchors
    for m in re.finditer(r'<a[^>]+href="([^"]+)"[^>]*>(.*?)</a>', body, re.S):
        href = m.group(1)
        if not href or href in seen:
            continue
        seen.add(href)
        host = urllib.parse.urlparse(href).hostname or ""
        path = urllib.parse.urlparse(href).path or ""
        if any(k in host for k in HUB_HOSTS) or any(
            k in host for k in ("pixeldrain", "gpdl", "bzzhr", "fsl")
        ) or "/download/" in path:
            anchors.append(("unknown", urllib.parse.urljoin(final_url, href)))
    return anchors


def is_hub(host):
    return any(h in host for h in HUB_HOSTS)


def unwrap_server(server, href, drive_url):
    host = urllib.parse.urlparse(href).hostname.lower()
    if not is_hub(host):
        return href.split("?")[0].split("#")[0]
    fid = href.split("?")[0].rstrip("/").rsplit("/", 1)[-1]
    tries = [
        ("GET", href, None),
        (
            "GET",
            f"{href}{'&' if '?' in href else '?'}download=1",
            None,
        ),
        ("POST", f"https://{host}/download/{fid}", f"id={fid}"),
    ]
    for method, target, body in tries:
        status, body_text, final_url = http(
            target, method=method, body=body, referer=drive_url, retries=2
        )
        if not body_text:
            continue
        m = re.search(r'"url"\s*:\s*"([^"]+)"', body_text) or re.search(
            r"location(?:\.href)?\s*=\s*['\"]([^'\"]+)['\"]", body_text
        )
        if m:
            cand = m.group(1).replace("\\/", "/")
            if cand.startswith("http") and cand != drive_url:
                return cand.split("?")[0].split("#")[0]
        fin = urllib.parse.urlparse(final_url).hostname.lower()
        if final_url != drive_url and not is_hub(fin):
            return final_url.split("?")[0].split("#")[0]
    return None


def page_url_for(target):
    tail = f"/{target['season']}/{target['episode']}" if target["type"] == "tv" else ""
    return f"{BASE}/{target['type']}/{target['id']}{tail}"


def parse_page(html, page):
    h1 = RE_H1.search(html)
    title = (
        re.sub(r"<[^>]+>", " ", h1.group(1)).strip()
        if h1
        else ""
    )
    file_titles = [m.group(1).strip() for m in RE_FILE_TITLE.finditer(html)]
    if not file_titles:
        return None
    badges = [m.group(1).strip() for m in RE_BADGE.finditer(html)]
    fmt_texts = [m.group(1).strip() for m in RE_FMT.finditer(html)]
    groups = []
    for i in range(0, len(fmt_texts) - 1, 2):
        groups.append(f"{fmt_texts[i]} {fmt_texts[i+1]}".strip())
    gw_matches = list(RE_GW_BTN.finditer(html))
    if not gw_matches:
        return None
    out = []
    for i in range(len(gw_matches)):
        href = gw_matches[i].group(1)
        if not href:
            continue
        label = re.sub(r"<[^>]+>", " ", gw_matches[i].group(2)).strip()
        provider = re.sub(r"download", "", label, flags=re.I).strip() or f"Provider {i+1}"
        out.append(
            {
                "page": page,
                "title": title or "Video",
                "group": groups[i] if i < len(groups) else "",
                "filename": file_titles[i] if i < len(file_titles) else "",
                "size": badges[i] if i < len(badges) else "",
                "provider": provider,
            },
            href,
        )
    return out[0] if out else None


def resolve_one(target, id, page):
    status, html, _ = http(page, retries=2)
    if status == 404:
        return []
    if status != 200:
        return []
    parsed = parse_page(html, page)
    if not parsed:
        return []
    row, gateway_url = parsed
    if not gateway_url:
        return []
    hub = unwrap_gateway(gateway_url)
    if not hub:
        return []
    anchors = hub_anchors(hub)
    if not anchors:
        return []
    results = []
    for server, href in anchors:
        final = unwrap_server(server, href, hub)
        if not final:
            continue
        results.append(
            {
                "kind": "mkv",
                "url": final,
                "label": f"{row['provider']} | {row['size']} | {server}",
                "expires_at": None,
                "expires_soon": False,
                "referer": page,
                "headers": {},
                "drm": False,
                "variants": [],
            }
        )
    return results


def main():
    ap = argparse.ArgumentParser(description="Resolve 4khdhub.one links.")
    ap.add_argument("urls", nargs="*")
    ap.add_argument("-s", "--search")
    ap.add_argument("-o", "--out", default="4khdhub_links.jsonl")
    ap.add_argument("--limit", type=int, default=10)
    args = ap.parse_args()

    targets = list(args.urls)
    if args.search:
        status, body, _ = http(f"{BASE}/?s={urllib.parse.quote(args.search)}")
        for m in re.finditer(r'<a[^>]+href="([^"]+)"[^>]*>(.*?)</a>', body or "", re.S):
            href = m.group(1)
            if "/movie-" in href or "/series-" in href:
                targets.append(urllib.parse.urljoin(BASE, href))
        targets = targets[: args.limit]

    if not targets:
        ap.print_help()
        return 1

    results = 0
    with open(args.out, "a", encoding="utf-8") as out:
        for raw in dict.fromkeys(
            [t if t.startswith("http") else f"{BASE}/{t.strip('/')}/" for t in targets]
        ):
            it = {"url": raw}
            m = re.search(r"/movie/([^/?#]+)", raw) or re.search(r"/tv/([^/?#]+)", raw)
            if not m:
                continue
            ident = m.group(1)
            kind = "tv" if "/tv/" in raw else "movie"
            season = 1
            episode = 1
            sm = re.search(r"/tv/[^/]+/(\d+)/(\d+)", raw)
            if sm:
                season, episode = int(sm.group(1)), int(sm.group(2))
            it.update({"type": kind, "id": ident, "season": season, "episode": episode})
            page = page_url_for(it)
            for row in resolve_one(it, ident, page):
                out.write(json.dumps({**it, **row, fetched_at: time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}, ensure_ascii=False) + "\n")
                results += 1
                log(f"+ {row['label']} -> {row['url']}")
    log(f"\n[done] {results} link(s) -> {args.out}")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)
