#!/usr/bin/env python3
"""
streamrip.fun resolver — single file.

Page -> mirror tokens (/get?t=...) -> 302 -> presigned Cloudflare R2 object.
No headless browser, no embeds, no ads, no HLS. Output is a direct .mkv/.mp4.

Usage:
    python streamrip.py --tmdb 35                 # auto: movie first, then tv
    python streamrip.py --movie 603
    python streamrip.py --tv 1399 1 1
    python streamrip.py --anime 16498 1
    python streamrip.py --url https://streamrip.fun/movie/603

Exit: 0 = results, 422 = nothing resolved (JSON with last_hop on stdout).

NOTE: this is the reference implementation invoked by hand. The website's
downloads pipeline runs the TypeScript port in src/lib/streamrip.ts (a
Cloudflare Worker cannot spawn Python) — keep the two in sync.
"""
import argparse, json, re, sys, time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from urllib.parse import urljoin

import httpx

BASE = "https://streamrip.fun"
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
HEADERS = {"User-Agent": UA, "Accept-Language": "en-US,en;q=0.9",
           "Accept": "text/html,application/xhtml+xml,*/*;q=0.8"}

TIMEOUT = 20
WORKERS = 4
EXPIRY_WARN = 900          # seconds
BUCKET_HOST = "r2.cloudflarestorage.com"

ANCHOR = re.compile(
    r'<a href="(/get\?t=[^"]+)"[^>]*class="[^"]*group[^"]*"[^>]*>(.*?)</a>', re.S)
TEXTS = re.compile(r'>([^<>]+)<')
EMPTY = ("no links yet", "couldn't load downloads", "couldn't find download links")
NOMIRROR = ("no links yet", "couldn't find download links")

QUALITY_RANK = {"2160p": 2160, "4k": 2160, "1440p": 1440, "1080p": 1080,
                "720p": 720, "480p": 480, "360p": 360}

MAGIC = {b"\x1a\x45\xdf\xa3": "mkv", b"\x00\x00\x00": "mp4"}


# ----------------------------------------------------------------------------- page

def fetch_page(client, url):
    for attempt in range(3):
        try:
            r = client.get(url, headers=HEADERS)
        except httpx.HTTPError as e:
            if attempt == 2:
                return None, repr(e)
            time.sleep(1.5 * (attempt + 1))
            continue
        if r.status_code in (403, 429) or r.status_code >= 500:
            if attempt < 2:
                time.sleep(1.5 * (attempt + 1))
                continue
        if r.status_code == 404:
            return None, "404"
        if r.status_code != 200:
            return None, f"http {r.status_code}"
        return r.text, None
    return None, "retries exhausted"


def parse_mirrors(html):
    """Only anchors inside the #downloads section, which is where every group lives."""
    cut = html.find('id="downloads"')
    if cut == -1:
        return []
    body = html[cut:]
    out, seen = [], set()
    for href, inner in ANCHOR.findall(body):
        if href in seen:
            continue
        seen.add(href)
        t = [x.strip() for x in TEXTS.findall(inner) if x.strip()]
        if len(t) < 4:
            continue
        quality, host, language, size = t[0], t[1], t[2], t[3]
        if not re.match(r"^\d{3,4}p$|^4k$", quality, re.I):
            continue
        out.append({"href": urljoin(BASE, href), "quality": quality,
                    "host": host, "language": language, "size": size,
                    "rank": QUALITY_RANK.get(quality.lower(), 0),
                    "bytes": parse_size(size)})
    return out


def parse_size(s):
    m = re.match(r"([\d.]+)\s*(GB|MB|KB)", s, re.I)
    if not m:
        return 0
    n = float(m.group(1))
    return int(n * {"GB": 1 << 30, "MB": 1 << 20, "KB": 1 << 10}[m.group(2).upper()])


def page_empty(html):
    low = html.lower()
    return any(k in low for k in NOMIRROR)


# --------------------------------------------------------------------------- resolve

def resolve(client, mirror, page_url):
    """One /get hop. Do NOT follow into the file."""
    r = client.get(mirror["href"], headers={"User-Agent": UA},
                   follow_redirects=False)
    loc = r.headers.get("location")
    if not loc:
        return {"_fail": mirror["href"], "_err": f"no location ({r.status_code})"}
    url = urljoin(mirror["href"], loc)
    if BUCKET_HOST not in url:
        return {"_fail": url, "_err": "location is not a bucket object"}
    return {"url": url, "mirror": mirror, "page_url": page_url}


def classify(url):
    ext = url.split("?")[0].rsplit(".", 1)[-1].lower()
    if ext in ("m3u8", "mpd", "mp4", "mkv", "webm"):
        return ext
    return None


def probe_bytes(client, url):
    """Range GET so we never pull the whole file."""
    try:
        r = client.get(url, headers={"User-Agent": UA, "Range": "bytes=0-15"},
                       timeout=TIMEOUT)
    except httpx.HTTPError:
        return False
    if r.status_code not in (200, 206):
        return False
    head = r.content[:16]
    return any(head.startswith(k) or (len(head) > 8 and head[4:8] == b"ftyp")
               for k in MAGIC)


def expiry(url):
    d = re.search(r"X-Amz-Date=(\d{8}T\d{6}Z)", url)
    e = re.search(r"X-Amz-Expires=(\d+)", url)
    if not (d and e):
        return None, False
    try:
        signed = datetime.strptime(d.group(1), "%Y%m%dT%H%M%SZ").replace(
            tzinfo=timezone.utc).timestamp()
    except ValueError:
        return None, False
    exp = int(signed + int(e.group(1)))
    return exp, (exp - time.time()) < EXPIRY_WARN


# ---------------------------------------------------------------------------- driver

def build(url, mirrors, client):
    def work(m):
        got = resolve(client, m, url)
        if "_fail" in got:
            return got
        kind = classify(got["url"])
        if not kind or not probe_bytes(client, got["url"]):
            return {"_fail": got["url"], "_err": "bytes not a media container"}
        exp, soon = expiry(got["url"])
        return {
            "source_page": url,
            "kind": kind,
            "url": got["url"],
            "referer": url,
            "headers": {},
            "drm": False,
            "expires_soon": soon,
            "expires_at": int(exp) if exp else None,
            "variants": [],
            "label": f'{m["quality"]} | {m["size"]} | {m["host"]}',
            "_rank": m["rank"],
            "_bytes": m["bytes"],
        }

    with ThreadPoolExecutor(max_workers=WORKERS) as ex:
        rows = list(ex.map(work, mirrors))

    good = [r for r in rows if "url" in r]
    good.sort(key=lambda r: (r["expires_soon"], -r["_rank"], -r["_bytes"]))
    for r in good:
        r.pop("_rank", None)
        r.pop("_bytes", None)
    return good, [r for r in rows if "_fail" in r]


def run(url):
    with httpx.Client(http2=True, timeout=TIMEOUT, follow_redirects=False) as client:
        html, err = fetch_page(client, url)
        if html is None:
            return 422, {"source_page": url, "error": err, "last_hop": url}
        mirrors = parse_mirrors(html)
        if not mirrors:
            return 422, {"source_page": url,
                         "error": "no links yet" if page_empty(html) else "no mirrors parsed",
                         "last_hop": url}
        good, failed = build(url, mirrors, client)
        if not good:
            return 422, {"source_page": url, "error": "no mirror resolved",
                         "failures": failed[:5], "last_hop": mirrors[0]["href"]}
        return 200, {"source_page": url, "count": len(good), "results": good,
                     "failed": len(failed)}


def candidates(args):
    if args.url:
        return [args.url]
    if args.movie:
        return [f"{BASE}/movie/{args.movie}"]
    if args.tv:
        i, s, e = args.tv
        return [f"{BASE}/tv/{i}/{s}/{e}"]
    if args.anime:
        i, e = args.anime
        return [f"{BASE}/anime/{i}/{e}"]
    if args.tmdb:
        return [f"{BASE}/movie/{args.tmdb}", f"{BASE}/tv/{args.tmdb}/1/1"]
    return []


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--tmdb")
    p.add_argument("--movie")
    p.add_argument("--tv", nargs=3, metavar=("ID", "SEASON", "EPISODE"))
    p.add_argument("--anime", nargs=2, metavar=("ANILIST_ID", "EPISODE"))
    p.add_argument("--url")
    a = p.parse_args()

    for url in candidates(a):
        code, payload = run(url)
        print(json.dumps(payload, indent=2))
        if code == 200:
            return 0
    return 422


if __name__ == "__main__":
    sys.exit(0 if main() == 0 else 422)
