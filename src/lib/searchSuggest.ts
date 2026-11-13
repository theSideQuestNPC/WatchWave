// =============================================================
// searchSuggest.ts — typo-tolerant prediction + spell correction
// -------------------------------------------------------------
// Powers the navbar autocomplete dropdown and the "Showing results for…"
// correction banner on /search. Everything is derived from live TMDB +
// AniList hits, ranked locally with a Damerau-Levenshtein similarity so
// misspelled queries ("intersteller", "attack on titen") still land on
// the right title.
// =============================================================

import { api, type MediaItem } from "@/lib/api";

export type Suggestion = {
  item: MediaItem;
  score: number;
};

export type SuggestResult = {
  /** Ranked predictions for the dropdown. */
  suggestions: Suggestion[];
  /** Best-guess corrected spelling, or "" when the query looks fine. */
  correction: string;
};

/** Lowercase, strip punctuation/diacritics, collapse whitespace. */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Damerau-Levenshtein distance (handles transposed letters like "teh"). */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const d: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = 0; i <= a.length; i++) d[i][0] = i;
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + cost);
      }
    }
  }
  return d[a.length][b.length];
}

/** 0..1 similarity — 1 means identical. */
export function similarity(a: string, b: string): number {
  const x = normalize(a);
  const y = normalize(b);
  if (!x || !y) return 0;
  const max = Math.max(x.length, y.length);
  return 1 - editDistance(x, y) / max;
}

/**
 * Fuzzy relevance of a title against the query. Rewards prefix matches and
 * per-word near-matches so a typo in one word doesn't tank the whole title.
 */
export function relevance(query: string, title: string): number {
  const q = normalize(query);
  const t = normalize(title);
  if (!q || !t) return 0;
  if (t === q) return 1;
  if (t.startsWith(q)) return 0.95;
  if (t.includes(q)) return 0.88;

  const qWords = q.split(" ");
  const tWords = t.split(" ");
  let sum = 0;
  for (const qw of qWords) {
    let best = 0;
    for (const tw of tWords) {
      if (tw === qw) best = Math.max(best, 1);
      else if (tw.startsWith(qw) && qw.length >= 3) best = Math.max(best, 0.9);
      else {
        const dist = editDistance(qw, tw);
        const tolerance = qw.length <= 4 ? 1 : qw.length <= 7 ? 2 : 3;
        if (dist <= tolerance) best = Math.max(best, 1 - dist / Math.max(qw.length, tw.length));
      }
    }
    sum += best;
  }
  const wordScore = sum / qWords.length;
  return Math.max(wordScore * 0.85, similarity(q, t) * 0.7);
}

function popularityBoost(item: MediaItem): number {
  const p = item.popularity ?? 0;
  return Math.min(p / 400, 1) * 0.08;
}

async function rawSearch(query: string): Promise<MediaItem[]> {
  const [movies, anime] = await Promise.all([
    api.searchMulti(query).catch(() => [] as MediaItem[]),
    api.searchAnime(query).catch(() => [] as MediaItem[]),
  ]);
  return [...movies, ...anime];
}

/** Progressive-trim retry: typos usually live near the end of a word. */
function trimVariants(query: string): string[] {
  const q = query.trim();
  const out: string[] = [];
  if (q.length >= 6) out.push(q.slice(0, q.length - 1));
  if (q.length >= 7) out.push(q.slice(0, q.length - 2));
  if (q.length >= 9) out.push(q.slice(0, Math.ceil(q.length * 0.6)));
  const words = q.split(/\s+/);
  if (words.length > 1) out.push(words[0]);
  return out;
}

/**
 * Predict titles for a (possibly misspelled) query.
 * Returns ranked suggestions plus a "did you mean" correction.
 */
export async function suggestTitles(query: string, limit = 8): Promise<SuggestResult> {
  const q = query.trim();
  if (q.length < 2) return { suggestions: [], correction: "" };

  let pool = await rawSearch(q);
  let ranked = rankPool(q, pool);

  // Nothing convincing? The query is probably misspelled — retry with
  // shortened variants so the remote APIs can still find the title.
  if (ranked.length === 0 || ranked[0].score < 0.62) {
    const variants = trimVariants(q);
    const extra = await Promise.all(variants.map((v) => rawSearch(v)));
    pool = [...pool, ...extra.flat()];
    ranked = rankPool(q, pool);
  }

  const suggestions = ranked.slice(0, limit);
  const top = suggestions[0];
  const correction =
    top &&
    normalize(top.item.title) !== normalize(q) &&
    top.score >= 0.5 &&
    relevance(q, top.item.title) < 0.88
      ? top.item.title
      : "";

  return { suggestions, correction };
}

function rankPool(query: string, pool: MediaItem[]): Suggestion[] {
  const seen = new Set<string>();
  const scored: Suggestion[] = [];
  for (const item of pool) {
    const key = `${item.type}-${item.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const score = relevance(query, item.title) + popularityBoost(item);
    if (score < 0.34) continue;
    scored.push({ item, score });
  }
  return scored.sort((a, b) => b.score - a.score);
}
