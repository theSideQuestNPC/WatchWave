#!/usr/bin/env python3
"""
vidvault_scrape.py - single-file scraper for vidvault.to

Given an IMDb ID, TMDb ID, vidvault URL, or a title search, it loads the title
page, reads EVERY quality offered, resolves each quality to its final direct
download URL, and writes results to JSONL (+ optional CSV).

Site internals it replicates (all found in the site's own JS):
  GET  /movie/{tmdb_or_imdb_id}                        page + quality list
  GET  /tv/{tmdb_or_imdb_id}/{season}/{episode}        page + quality list
  GET  /download-link/{type}/{id}[/{s}/{e}]/{quality}  -> {"url": "..."}
  POST /start-conversion/{type}/{id}[/{s}/{e}]/{quality} -> {"jobId": "..."}
  GET  /job/{jobId}                                    -> progress JSON
  TMDb /search/multi                                   for --search
  checker.vidvault.ru/movie|tv/{id}                    availability oracle

Usage:
  python vidvault_scrape.py tt15239678
  python vidvault_scrape.py 693134 --csv dune.csv
  python vidvault_scrape.py https://vidvault.to/movie/tt15239678
  python vidvault_scrape.py -s "dune part two"
  python vidvault_scrape.py tt0903747 -S 1 -E 1
  python vidvault_scrape.py -f ids.txt -o all.jsonl -c 4 --delay 0.5
  python vidvault_scrape.py tt0903747 --all-episodes -S 1

Requires Python 3.8+. No third-party packages.

NOTE: this is the reference implementation invoked by hand. The website's
downloads pipeline runs the TypeScript port in src/lib/vidvault.ts (a
Cloudflare Worker cannot spawn Python) — keep the two in sync. The port polls a
conversion job for seconds rather than --max-wait, and serves files through
/api/download-file because the file host only answers a vidvault.to referrer.
"""

import argparse
import csv
import json
import os
import random
import re
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from html import unescape

BASE = "https://vidvault.to"
CHECKER = "https://checker.vidvault.ru"
TMDB = "https://api.themoviedb.org/3"
TMDB_KEY = "54e00466a09676df57ba51c4ca30b1a6"

HEADERS = {
    "User-Agent": ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                   "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"),
    "Accept": "text/html,application/json,*/*",
    "Accept-Language": "en-US,en;q=0.9",
    "Referer": BASE + "/",
}

RE_ITEM = re.compile(r'<div class="quality-item" id="item-([0-9]{3,4}p)">(.*?)</div>', re.S)
RE_SIZE = re.compile(r'<small>\s*\(\s*([\d.]+\s*[KMG]B)\s*\)\s*</small>', re.I)
RE_H1 = re.compile(r"<h1>(.*?)</h1>", re.S)
RE_TT = re.compile(r"^tt\d{5,9}$", re.I)
RE_NUM = re.compile(r"^\d{1,9}$")
RE_VV = re.compile(r"vidvault\.[a-z]+/(movie|tv)/([^/?#]+)(?:/(\d+)/(\d+))?", re.I)

PRINT_LOCK = threading.Lock()
WRITE_LOCK = threading.Lock()


# ----------------------------------------------------------------- transport
def http(url, method="GET", retries=6, timeout=60, backoff=1.1):
    """GET/POST with retries. Returns (status|None, body)."""
    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(url, method=method, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.getcode(), r.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            body = ""
            try:
                body = e.read().decode("utf-8", "replace")
            except Exception:
                pass
            if e.code < 500 and e.code != 429:
                return e.code, body
            if attempt == retries:
                return e.code, body
        except Exception:
            if attempt == retries:
                return None, ""
        time.sleep(backoff * attempt + random.random() * 0.4)
    return None, ""


def log(msg):
    with PRINT_LOCK:
        print(msg, flush=True)


# ------------------------------------------------------------------- targets
def parse_target(raw):
    """'tt0137523' | '550' | url | 'tv:1396:1:1' -> dict or None."""
    s = raw.strip()
    m = RE_VV.search(s)
    if m:
        kind, ident = m.group(1).lower(), m.group(2)
        return {"type": kind, "id": ident,
                "season": int(m.group(3) or 1), "episode": int(m.group(4) or 1)}
    if s.lower().startswith("tv:"):
        p = s.split(":")
        return {"type": "tv", "id": p[1], "season": int(p[2]) if len(p) > 2 else 1,
                "episode": int(p[3]) if len(p) > 3 else 1}
    if RE_TT.match(s) or RE_NUM.match(s):
        return {"type": "movie", "id": s, "season": 1, "episode": 1}
    return None


def tmdb_search(query, limit=10):
    url = (f"{TMDB}/search/multi?api_key={TMDB_KEY}&language=en-US"
           f"&query={urllib.parse.quote(query)}&page=1")
    status, body = http(url)
    if status != 200:
        return []
    out = []
    for r in json.loads(body).get("results", []):
        if r.get("media_type") not in ("movie", "tv"):
            continue
        year = (r.get("release_date") or r.get("first_air_date") or "")[:4]
        out.append({"type": r["media_type"], "id": str(r["id"]),
                    "title": r.get("title") or r.get("name"), "year": year,
                    "season": 1, "episode": 1})
        if len(out) >= limit:
            break
    return out


def availability(ident, kind):
    path = f"/movie/{ident}" if kind == "movie" else f"/tv/{ident}/1/1"
    status, body = http(CHECKER + path, retries=3, timeout=30)
    if status != 200:
        return "unknown"
    try:
        d = json.loads(body)
        return "available" if d.get("v1") == "available" or d.get("v2") == "available" else "unavailable"
    except Exception:
        return "unknown"


# ------------------------------------------------------------------ scraping
def page_url(it):
    if it["type"] == "movie":
        return f"{BASE}/movie/{it['id']}"
    return f"{BASE}/tv/{it['id']}/{it['season']}/{it['episode']}"


def dl_url(it, quality):
    tail = f"/{it['season']}/{it['episode']}" if it["type"] == "tv" else ""
    return f"{BASE}/download-link/{it['type']}/{it['id']}{tail}/{quality}"


def conv_url(it, quality):
    tail = f"/{it['season']}/{it['episode']}" if it["type"] == "tv" else ""
    return f"{BASE}/start-conversion/{it['type']}/{it['id']}{tail}/{quality}"


def parse_page(html):
    title = "Unknown"
    m = RE_H1.search(html)
    if m:
        title = unescape(re.sub(r"<[^>]+>", "", m.group(1))).strip()
    qualities = []
    for q, block in RE_ITEM.findall(html):
        sm = RE_SIZE.search(block)
        qualities.append((q, sm.group(1) if sm else ""))
    return title, qualities


def clean_url(u):
    u = str(u).split("?")[0].split("#")[0]
    if not u.lower().endswith(".mkv"):
        u += ".mkv"
    return u


def resolve_quality(it, quality, allow_convert, max_wait, delay):
    """Return direct URL, or None. Mirrors the site's own retry + convert flow."""
    for _ in range(5):
        status, body = http(dl_url(it, quality), retries=4)
        if status == 200 and body.strip().startswith("{"):
            try:
                u = json.loads(body).get("url")
                if u:
                    return clean_url(u)
            except Exception:
                pass
        if not allow_convert:
            return None

        # Not converted yet -> ask the site to convert, then poll the job.
        status, body = http(conv_url(it, quality), method="POST", retries=3)
        job = None
        if status == 200:
            try:
                job = json.loads(body).get("jobId")
            except Exception:
                job = None
        if not job or job == "existing":
            time.sleep(1.0)
            continue

        deadline = time.time() + max_wait
        while time.time() < deadline:
            time.sleep(2.0)
            s2, b2 = http(f"{BASE}/job/{job}?t={int(time.time()*1000)}", retries=2, timeout=30)
            if s2 != 200:
                continue
            try:
                st = json.loads(b2).get("status")
            except Exception:
                continue
            if st == "done":
                break
            if st == "error":
                return None
        time.sleep(delay)
    return None


def scrape_one(it, args):
    url = page_url(it)
    status, html = http(url)
    if status != 200:
        log(f"[!] {it['type']}/{it['id']}: page HTTP {status}")
        return it, "Unknown", [], f"page HTTP {status}"

    title, qualities = parse_page(html)
    if not qualities:
        log(f"[!] {title} ({it['type']}/{it['id']}): no qualities found")
        return it, title, [], "no qualities"

    log(f"[+] {title} — {len(qualities)} quality option(s)")
    rows = []
    for quality, size in qualities:
        link = resolve_quality(it, quality, not args.no_convert, args.max_wait, args.delay)
        if link:
            rows.append({"quality": quality, "size": size, "url": link})
            log(f"    {quality:<6} {size:<10} OK")
        else:
            log(f"    {quality:<6} {size:<10} FAILED")
        time.sleep(args.delay)
    return it, title, rows, None if rows else "no links resolved"


# ------------------------------------------------------------------- output
def load_seen(path):
    seen = set()
    if not path or not os.path.exists(path):
        return seen
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            try:
                r = json.loads(line)
                seen.add((r.get("input"), r.get("quality")))
            except Exception:
                pass
    return seen


def write_row(fh, csv_writer, row):
    with WRITE_LOCK:
        fh.write(json.dumps(row, ensure_ascii=False) + "\n")
        fh.flush()
        if csv_writer:
            csv_writer.writerow([row.get(k, "") for k in CSV_FIELDS])


CSV_FIELDS = ["input", "type", "id", "title", "season", "episode",
              "quality", "size", "url", "fetched_at", "error"]


# --------------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser(
        description="Scrape every download link vidvault.to exposes for a title.")
    ap.add_argument("targets", nargs="*", help="IMDb ID, TMDb ID, or vidvault URL")
    ap.add_argument("-s", "--search", help="search by title instead of an ID")
    ap.add_argument("-f", "--file", help="file with one target per line")
    ap.add_argument("-o", "--out", default="vidvault_links.jsonl", help="JSONL output (default: %(default)s)")
    ap.add_argument("--csv", help="also write a CSV here")
    ap.add_argument("-c", "--concurrency", type=int, default=2, help="parallel titles (default: 2)")
    ap.add_argument("--delay", type=float, default=0.6, help="pause between requests (default: 0.6s)")
    ap.add_argument("-S", "--season", type=int, default=1, help="season for TV targets")
    ap.add_argument("-E", "--episode", type=int, default=1, help="episode for TV targets")
    ap.add_argument("--all-episodes", action="store_true",
                    help="with a TV target: also walk E1..N of the season (stops at 3 misses)")
    ap.add_argument("--no-convert", action="store_true", help="don't trigger server-side conversion")
    ap.add_argument("--max-wait", type=int, default=900, help="max seconds to wait on a conversion")
    ap.add_argument("--check", action="store_true", help="query the availability oracle first")
    ap.add_argument("--dry-run", action="store_true", help="print parsed qualities, resolve nothing")
    args = ap.parse_args()

    raw = list(args.targets)
    if args.file:
        with open(args.file, encoding="utf-8") as fh:
            raw += [ln.strip() for ln in fh if ln.strip() and not ln.startswith("#")]

    items = []
    for r in raw:
        it = parse_target(r)
        if it:
            it["input"] = r
            it.setdefault("season", args.season)
            it.setdefault("episode", args.episode)
            if it["type"] == "tv" and RE_TT.match(r) or RE_NUM.match(r or ""):
                it["season"], it["episode"] = args.season, args.episode
            items.append(it)
        else:
            log(f"[?] unparseable target: {r}")

    if args.search:
        for hit in tmdb_search(args.search):
            hit["input"] = args.search
            hit["season"], hit["episode"] = args.season, args.episode
            log(f"[search] {hit['type']:<5} {hit['id']:<8} {hit['title']} {hit['year']}")
            items.append(hit)
        if not items:
            log("[search] no matches")
            return 1

    if not items:
        ap.print_help()
        return 1

    if args.check:
        for it in items:
            it["availability"] = availability(it["id"], it["type"])
            log(f"[check] {it['type']}/{it['id']}: {it['availability']}")

    if args.all_episodes:
        expanded = []
        for it in items:
            if it["type"] != "tv":
                expanded.append(it)
                continue
            misses = 0
            ep = it["episode"]
            while misses < 3:
                cand = dict(it, episode=ep)
                st, _ = http(page_url(cand), retries=2, timeout=30)
                if st == 200:
                    expanded.append(cand)
                    misses = 0
                else:
                    misses += 1
                ep += 1
                time.sleep(args.delay)
        items = expanded

    if args.dry_run:
        for it in items:
            st, html = http(page_url(it))
            title, qualities = parse_page(html) if st == 200 else ("?", [])
            log(f"{title} :: {[q for q, _ in qualities]}")
        return 0

    seen = load_seen(args.out)
    out_fh = open(args.out, "a", encoding="utf-8")
    csv_fh = open(args.csv, "w", newline="", encoding="utf-8") if args.csv else None
    csv_writer = csv.DictWriter(csv_fh, fieldnames=CSV_FIELDS) if csv_fh else None
    if csv_writer:
        csv_writer.writeheader()

    total = 0
    try:
        with ThreadPoolExecutor(max_workers=max(1, args.concurrency)) as pool:
            futs = {pool.submit(scrape_one, it, args): it for it in items}
            for fut in as_completed(futs):
                it, title, rows, err = fut.result()
                base = {"input": it.get("input"), "type": it["type"], "id": it["id"],
                        "title": title, "season": it["season"], "episode": it["episode"],
                        "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
                if not rows:
                    write_row(out_fh, csv_writer, dict(base, quality="", size="", url="", error=err))
                for r in rows:
                    if (it.get("input"), r["quality"]) in seen:
                        continue
                    write_row(out_fh, csv_writer, dict(base, **r, error=""))
                    total += 1
    finally:
        out_fh.close()
        if csv_fh:
            csv_fh.close()

    log(f"\n[done] {total} new link(s) -> {args.out}" + (f" / {args.csv}" if args.csv else ""))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)
