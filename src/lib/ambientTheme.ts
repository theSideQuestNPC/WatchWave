// =============================================================
// ambientTheme.ts
// The title's own colour, shared by the hero and the details sheet.
// Sampled from the poster AND the backdrop (same-origin proxy first, direct
// CORS fetch as a backup), persisted per title, reused everywhere.
// =============================================================

import { useEffect, useMemo, useReducer, useRef, useState, type CSSProperties } from "react";
import type { MediaItem } from "@/lib/api";

export type AmbientTheme = { theme: string; dim: string };

type ThemeSource = Pick<MediaItem, "type" | "id"> & {
  poster?: string;
  backdrop?: string;
  themeColor?: string;
};

// Bump when the extractor changes: stored themes from older versions are
// ignored and re-sampled, instead of keeping their wrong colour forever.
const STORE_VERSION = 5;
const ANIME_FALLBACK_HEX = "#8a1f28";
const HUE_BINS = 36;
// Lightness band for the flat ambient fill. Lower both to darken, raise to brighten.
const LIGHT_MIN = 0.16;
const LIGHT_MAX = 0.24;
const SAMPLE_MAX = 50;

// Shown while sampling runs, and when artwork has no real colour. Deliberately
// grey: a wrong hue is worse than none.
const NEUTRAL: AmbientTheme = { theme: "hsl(220 10% 22%)", dim: "hsl(220 10% 22%)" };

const themeCache = new Map<string, AmbientTheme>();
const themeInflight = new Map<string, Promise<void>>();
const themeMiss = new Set<string>();

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return [h, s, l];
}

function hsl(h: number, s: number, l: number): string {
  return `hsl(${Math.round(((h % 360) + 360) % 360)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%)`;
}

// Clamped so the glow stays legible on the dark sheet instead of blowing out
// to neon or washing out to grey.
function buildTheme(h: number, s: number, l: number): AmbientTheme {
  const sat = Math.min(0.75, Math.max(0.3, s));
  // Keep the fill dark enough for readable content while retaining a visible
  // version of the sampled hue across the page.
  const light = Math.min(LIGHT_MAX, Math.max(LIGHT_MIN, l * 0.5));
  // One flat colour: `dim` is the same value, so anything still blending
  // --theme into --theme-dim renders a single solid tone, not a gradient.
  const flat = hsl(h, sat, light);
  return { theme: flat, dim: flat };
}

function hexToTheme(hex: string): AmbientTheme | null {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  let value = match[1];
  if (value.length === 3) value = value[0] + value[0] + value[1] + value[1] + value[2] + value[2];
  const n = parseInt(value, 16);
  const [h, s, l] = rgbToHsl((n >> 16) & 255, (n >> 8) & 255, n & 255);
  return buildTheme(h, s, l);
}

function fallbackTheme(_item: ThemeSource | null | undefined): AmbientTheme {
  return NEUTRAL;
}

function themeKey(item: Pick<MediaItem, "type" | "id">): string {
  return `${item.type}:${item.id}`;
}

function readStoredTheme(key: string): AmbientTheme | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AmbientTheme> & { v?: number };
    if (
      parsed?.v === STORE_VERSION &&
      typeof parsed.theme === "string" &&
      typeof parsed.dim === "string"
    ) {
      return { theme: parsed.theme, dim: parsed.dim };
    }
  } catch {
    /* unreadable/corrupt entry — re-extract */
  }
  return null;
}

function storeTheme(key: string, theme: AmbientTheme) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify({ ...theme, v: STORE_VERSION }));
  } catch {
    /* quota exhausted — the in-memory cache still works */
  }
}

function runWhenIdle(fn: () => void) {
  const ric = (
    window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    }
  ).requestIdleCallback;
  if (typeof ric === "function") ric(fn, { timeout: 2000 });
  else window.setTimeout(fn, 1);
}

/* ── Image loading ────────────────────────────────────────────────────── */

type ArtKind = "poster" | "backdrop";

// TMDB only serves fixed sizes per kind: posters have w342 (no w300),
// backdrops have w300. A size that doesn't exist 404s, which used to make the
// whole extraction fail silently.
function sizedUrl(url: string, kind: ArtKind): string {
  return url.replace(/\/t\/p\/(w\d+|original)\//, `/t/p/${kind === "poster" ? "w342" : "w300"}/`);
}

const viaProxy = (u: string) => `/api/public/img?u=${encodeURIComponent(u)}`;

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function loadArtwork(url: string, kind: ArtKind): Promise<HTMLImageElement | null> {
  const sized = sizedUrl(url, kind);
  return (await loadImage(viaProxy(sized))) ?? (await loadImage(sized));
}

/* ── Colour sampling ──────────────────────────────────────────────────── */

type Hist = {
  w: Float64Array; // weight per hue bin
  x: Float64Array; // sum of weight * cos(hue)
  y: Float64Array; // sum of weight * sin(hue)
  s: Float64Array; // sum of weight * saturation
  l: Float64Array; // sum of weight * lightness
  coloured: number; // pixels that carried real colour
  total: number; // pixels sampled
};

function sampleHistogram(img: HTMLImageElement): Hist | null {
  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  if (!nw || !nh) return null;
  const scale = SAMPLE_MAX / Math.max(nw, nh);
  const W = Math.max(8, Math.round(nw * scale));
  const H = Math.max(8, Math.round(nh * scale));

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, W, H);

  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, W, H).data;
  } catch {
    return null; // tainted canvas
  }

  const hist: Hist = {
    w: new Float64Array(HUE_BINS),
    x: new Float64Array(HUE_BINS),
    y: new Float64Array(HUE_BINS),
    s: new Float64Array(HUE_BINS),
    l: new Float64Array(HUE_BINS),
    coloured: 0,
    total: 0,
  };

  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      const i = (py * W + px) * 4;
      if (data[i + 3] < 128) continue;
      hist.total++;

      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const d = max - min;
      const l = (max + min) / 510;

      // Skip near-black, near-white and grey: they carry no hue.
      if (l < 0.1 || l > 0.93 || d < 24) continue;
      const sat = Math.min(1, d / 255 / (1 - Math.abs(2 * l - 1) || 1e-6));
      if (sat < 0.25) continue;

      let h: number;
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h = (h * 60 + 360) % 360;

      // Weight by chroma (not brightness, which let small bright highlights
      // beat large dark areas) and favour the centre, where the subject and
      // the poster's key colour live, over the edges.
      const cx = (px + 0.5) / W - 0.5;
      const cy = (py + 0.5) / H - 0.5;
      const centre = 1 - 0.6 * Math.min(1, (cx * cx + cy * cy) * 2);
      const weight = (d / 255) * centre;

      const bin = Math.floor(h / (360 / HUE_BINS)) % HUE_BINS;
      const rad = (h * Math.PI) / 180;
      hist.coloured++;
      hist.w[bin] += weight;
      hist.x[bin] += weight * Math.cos(rad);
      hist.y[bin] += weight * Math.sin(rad);
      hist.s[bin] += weight * sat;
      hist.l[bin] += weight * l;
    }
  }
  return hist;
}

function pickTheme(parts: { hist: Hist; weight: number }[]): AmbientTheme | null {
  const w = new Float64Array(HUE_BINS);
  const x = new Float64Array(HUE_BINS);
  const y = new Float64Array(HUE_BINS);
  const s = new Float64Array(HUE_BINS);
  const l = new Float64Array(HUE_BINS);
  let coloured = 0;
  let total = 0;

  for (const { hist, weight } of parts) {
    coloured += hist.coloured * weight;
    total += hist.total * weight;
    for (let b = 0; b < HUE_BINS; b++) {
      w[b] += hist.w[b] * weight;
      x[b] += hist.x[b] * weight;
      y[b] += hist.y[b] * weight;
      s[b] += hist.s[b] * weight;
      l[b] += hist.l[b] * weight;
    }
  }

  // Essentially monochrome artwork: no honest colour to report.
  if (total === 0 || coloured / total < 0.04) return null;

  let best = -1;
  let bestW = 0;
  for (let b = 0; b < HUE_BINS; b++) {
    const smoothed =
      w[b] * 0.5 + (w[(b + 1) % HUE_BINS] + w[(b - 1 + HUE_BINS) % HUE_BINS]) * 0.25;
    if (smoothed > bestW) {
      bestW = smoothed;
      best = b;
    }
  }
  if (best < 0) return null;

  // Circular mean over the winning bin and its neighbours.
  let sx = 0;
  let sy = 0;
  let sw = 0;
  let ss = 0;
  let sl = 0;
  for (let off = -1; off <= 1; off++) {
    const b = (best + off + HUE_BINS) % HUE_BINS;
    sx += x[b];
    sy += y[b];
    sw += w[b];
    ss += s[b];
    sl += l[b];
  }
  if (sw === 0) return null;

  const hue = ((Math.atan2(sy, sx) * 180) / Math.PI + 360) % 360;
  const sat = ss / sw;
  if (sat < 0.15) return null;

  return buildTheme(hue, sat, sl / sw);
}

async function extractFromArtwork(item: ThemeSource): Promise<AmbientTheme | null> {
  const [poster, backdrop] = await Promise.all([
    item.poster ? loadArtwork(item.poster, "poster") : Promise.resolve(null),
    item.backdrop ? loadArtwork(item.backdrop, "backdrop") : Promise.resolve(null),
  ]);

  // The poster is the designed artwork (its key colour is the brand colour);
  // the backdrop is a random still, so it only gets to nudge the vote.
  const parts: { hist: Hist; weight: number }[] = [];
  if (poster) {
    const hist = sampleHistogram(poster);
    if (hist) parts.push({ hist, weight: 1 });
  }
  if (backdrop) {
    const hist = sampleHistogram(backdrop);
    if (hist) parts.push({ hist, weight: 0.6 });
  }
  return parts.length ? pickTheme(parts) : null;
}

async function ensureTheme(item: ThemeSource) {
  const key = themeKey(item);
  if (themeCache.has(key) || themeMiss.has(key)) return;

  const existing = themeInflight.get(key);
  if (existing) return existing;

  const job = (async () => {
    // AniList hands us the cover's dominant colour with the item.
    if (item.type === "anime" && item.themeColor) {
      const direct = hexToTheme(item.themeColor);
      if (direct) {
        themeCache.set(key, direct);
        storeTheme(key, direct);
        return;
      }
    }

    const stored = readStoredTheme(key);
    if (stored) {
      themeCache.set(key, stored);
      return;
    }

    let theme = await extractFromArtwork(item);
    if (!theme && item.type === "anime") theme = hexToTheme(ANIME_FALLBACK_HEX);
    if (theme) {
      themeCache.set(key, theme);
      storeTheme(key, theme);
    } else {
      themeMiss.add(key); // don't retry every mount this session
    }
  })().finally(() => themeInflight.delete(key));

  themeInflight.set(key, job);
  return job;
}

/**
 * The title's ambient colour. Paints instantly from the persisted theme (or a
 * neutral grey) and upgrades once the artwork has been sampled.
 */
export function useAmbientTheme(
  item: ThemeSource | null | undefined,
  eager = false,
): AmbientTheme {
  const [tick, bump] = useReducer((n: number) => n + 1, 0);
  const key = item ? themeKey(item) : null;

  useEffect(() => {
    if (!item || !key) return;
    if (themeCache.has(key)) return;
    const stored = readStoredTheme(key);
    if (stored) {
      themeCache.set(key, stored);
      bump();
      return;
    }
    let cancelled = false;
    const extract = () => {
      if (cancelled) return;
      ensureTheme(item).then(() => {
        if (!cancelled) bump();
      });
    };
    if (eager) extract();
    else runWhenIdle(extract);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, eager]);

  return useMemo(() => {
    void tick;
    if (!item) return fallbackTheme(undefined);
    if (item.type === "anime" && item.themeColor) {
      const direct = hexToTheme(item.themeColor);
      if (direct) return direct;
    }
    return themeCache.get(themeKey(item)) ?? readStoredTheme(themeKey(item)) ?? fallbackTheme(item);
  }, [item?.type, item?.id, item?.themeColor, tick]);
}

/** CSS custom properties the ambient gradients read from. */
export function ambientVars(theme: AmbientTheme): CSSProperties {
  return { ["--theme" as string]: theme.theme, ["--theme-dim" as string]: theme.dim } as CSSProperties;
}

// ── Smooth theme transitions ──────────────────────────────────────────────────
// Tweens HSL with requestAnimationFrame (works in every browser, unlike
// @property). Hue takes the shortest path round the wheel, EXCEPT when either
// end is a grey: a grey's hue is meaningless, so we borrow the other end's hue
// and only fade saturation. Otherwise grey (hue 220) -> red crossed purple.

function hslaFromString(color: string): [number, number, number] | null {
  const m = color
    .trim()
    .match(
      /^hsla?\(\s*([-+]?\d+(?:\.\d+)?)(?:deg)?\s*[,\s]\s*([-+]?\d+(?:\.\d+)?)(%)?\s*[,\s]\s*([-+]?\d+(?:\.\d+)?)(%)?\s*(?:[,/]\s*[-+]?\d*\.?\d+%?\s*)?\)$/,
    );
  if (!m) return null;
  const h = parseFloat(m[1]);
  const s = parseFloat(m[2]) / (m[3] ? 100 : 1);
  const l = parseFloat(m[4]) / (m[5] ? 100 : 1);
  return [((h % 360) + 360) % 360, Math.max(0, Math.min(1, s)), Math.max(0, Math.min(1, l))];
}

const FALLBACK_HSL: [number, number, number] = [0, 0, 0.08];
const GREY_SAT = 0.15;

function parseOrFallback(color: string): [number, number, number] {
  return hslaFromString(color) ?? [...FALLBACK_HSL];
}

function shortestHueDelta(from: number, to: number): number {
  let d = to - from;
  if (d > 180) d -= 360;
  else if (d <= -180) d += 360;
  return d;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

interface AnimatedTheme {
  theme: string;
  dim: string;
}

export function useAnimatedTheme(target: AmbientTheme, tick: number): AnimatedTheme {
  void tick;

  const [current, setCurrent] = useState<AnimatedTheme>(() => ({
    theme: target.theme,
    dim: target.dim,
  }));

  // Read the live colour through a ref so the effect only restarts when the
  // target changes, not on every animation frame.
  const currentRef = useRef(current);
  currentRef.current = current;

  useEffect(() => {
    const fromTheme = parseOrFallback(currentRef.current.theme);
    const fromDim = parseOrFallback(currentRef.current.dim);
    const toTheme = parseOrFallback(target.theme);
    const toDim = parseOrFallback(target.dim);

    // Greys have no real hue: borrow the other end's so we never sweep
    // through unrelated colours (purple) on the way.
    for (const [from, to] of [
      [fromTheme, toTheme],
      [fromDim, toDim],
    ] as const) {
      if (from[1] < GREY_SAT) from[0] = to[0];
      else if (to[1] < GREY_SAT) to[0] = from[0];
    }

    const settled =
      Math.abs(shortestHueDelta(fromTheme[0], toTheme[0])) < 0.5 &&
      Math.abs(toTheme[1] - fromTheme[1]) < 0.01 &&
      Math.abs(toTheme[2] - fromTheme[2]) < 0.01 &&
      Math.abs(shortestHueDelta(fromDim[0], toDim[0])) < 0.5 &&
      Math.abs(toDim[1] - fromDim[1]) < 0.01 &&
      Math.abs(toDim[2] - fromDim[2]) < 0.01;
    if (settled) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) {
      setCurrent({ theme: target.theme, dim: target.dim });
      return;
    }

    const TRANSITION_MS = 2200;
    const start = performance.now();
    let raf: number | null = null;

    const step = (now: number) => {
      const t = Math.min(1, (now - start) / TRANSITION_MS);
      const e = easeInOutCubic(t);

      const hTheme = (((fromTheme[0] + shortestHueDelta(fromTheme[0], toTheme[0]) * e) % 360) + 360) % 360;
      const hDim = (((fromDim[0] + shortestHueDelta(fromDim[0], toDim[0]) * e) % 360) + 360) % 360;

      const sTheme = fromTheme[1] + (toTheme[1] - fromTheme[1]) * e;
      const lTheme = fromTheme[2] + (toTheme[2] - fromTheme[2]) * e;
      const sDim = fromDim[1] + (toDim[1] - fromDim[1]) * e;
      const lDim = fromDim[2] + (toDim[2] - fromDim[2]) * e;

      setCurrent({
        theme: `hsl(${hTheme.toFixed(2)} ${(sTheme * 100).toFixed(1)}% ${(lTheme * 100).toFixed(1)}%)`,
        dim: `hsl(${hDim.toFixed(2)} ${(sDim * 100).toFixed(1)}% ${(lDim * 100).toFixed(1)}%)`,
      });

      if (t < 1) raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => {
      if (raf !== null) cancelAnimationFrame(raf);
    };
  }, [target.theme, target.dim]);

  return current;
}