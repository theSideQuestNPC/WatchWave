import { useEffect, useMemo, useRef, useState } from "react";

import { channelLogo, type LiveChannel } from "@/lib/liveTv";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Logo wall: a wall of logos (leagues, TV networks...) behind the whole page. A flat white
// copy sits underneath; a full-colour copy sits on top, revealed only inside a
// liquid blob that chases the cursor (a main blob plus lagging blobs that
// stretch behind it), so one hover colours every logo the blob touches.
// ---------------------------------------------------------------------------

const REVEAL_RADIUS = 120; // px, size of the colour blob (set 15 for a pin-prick)
const REVEAL_FEATHER = 15; // px, soft liquid edge of the blob
const FOLLOW = [0.34, 0.2, 0.12, 0.07]; // how fast each blob chases the cursor
const BLOB_SCALE = [1, 0.82, 0.64, 0.46]; // trailing blobs are smaller
const SPLASHES = [
  { x: -82, y: -34, scale: 0.2 },
  { x: 52, y: -76, scale: 0.16 },
  { x: 108, y: 28, scale: 0.23 },
  { x: -22, y: 88, scale: 0.19 },
  { x: -118, y: 49, scale: 0.13 },
  { x: 66, y: 112, scale: 0.15 },
  { x: -44, y: -126, scale: 0.12 },
]; // uneven satellite marks keep the reveal from looking like a smooth, even halo
const GRID_CELL = 112; // px per logo cell: bigger logos, tight gaps
const GRID_CELLS = 170;
const NO_MASK = "linear-gradient(transparent, transparent)";

/** `safe` means the pixels were readable, so a flat backdrop could be removed and a white
 *  silhouette is trustworthy. Unsafe logos (host blocks CORS) are shown dimmed in grey instead,
 *  so a logo with a solid background looks like a tile rather than a blank white block. */
type CleanedLogo = { url: string; safe: boolean };

const cleanedCache = new Map<string, Promise<CleanedLogo | null>>();

/** Some badges ship on a solid backdrop, which would show as a white block. Flood-fill it away
 *  from the edges. Returns null if the image is already transparent at its corners. */
function stripBackdrop(img: HTMLImageElement): string | null {
  const longest = Math.max(img.naturalWidth, img.naturalHeight);
  if (!longest) return null;
  const scale = Math.min(1, 256 / longest);
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);
  const image = ctx.getImageData(0, 0, w, h); // throws if the image tainted the canvas
  const px = image.data;

  const corners = [0, (w - 1) * 4, (h - 1) * w * 4, ((h - 1) * w + (w - 1)) * 4];
  const [br, bg, bb] = [px[corners[0]], px[corners[0] + 1], px[corners[0] + 2]];
  const near = (i: number) =>
    px[i + 3] >= 250 &&
    Math.abs(px[i] - br) + Math.abs(px[i + 1] - bg) + Math.abs(px[i + 2] - bb) <= 90;
  if (!corners.every((i) => near(i))) return null;

  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  while (stack.length) {
    const p = stack.pop() as number;
    if (seen[p]) continue;
    seen[p] = 1;
    if (!near(p * 4)) continue;
    px[p * 4 + 3] = 0;
    const x = p % w;
    const y = (p - x) / w;
    if (x > 0) stack.push(p - 1);
    if (x < w - 1) stack.push(p + 1);
    if (y > 0) stack.push(p - w);
    if (y < h - 1) stack.push(p + w);
  }
  ctx.putImageData(image, 0, 0);
  return canvas.toDataURL("image/png");
}

const LOAD_TIMEOUT = 6000;

function loadImage(src: string, cors: boolean): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    if (cors) img.crossOrigin = "anonymous";
    const timer = window.setTimeout(() => resolve(null), LOAD_TIMEOUT);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

/** Resolves to a transparent-background version of the logo, the original URL when the host blocks
 *  pixel access, or null when the image is dead (so it never shows as a broken-image icon). */
function cleanLogo(src: string): Promise<CleanedLogo | null> {
  let pending = cleanedCache.get(src);
  if (!pending) {
    pending = (async () => {
      const withCors = await loadImage(src, true);
      if (withCors) {
        try {
          return { url: stripBackdrop(withCors) ?? src, safe: true };
        } catch {
          return { url: src, safe: false }; // canvas blocked: use the image untouched
        }
      }
      // No CORS headers: it may still display fine, we just can't clean it.
      return (await loadImage(src, false)) ? { url: src, safe: false } : null;
    })();
    cleanedCache.set(src, pending);
  }
  return pending;
}

/** Logos appear one by one as they load, so a single slow image can't hold the wall back. */
function useCleanedLogos(logos: Record<string, string>): Record<string, CleanedLogo> {
  const [cleaned, setCleaned] = useState<Record<string, CleanedLogo>>({});
  useEffect(() => {
    let live = true;
    for (const [key, src] of Object.entries(logos)) {
      void cleanLogo(src).then((logo) => {
        if (live && logo)
          setCleaned((current) => (current[key] === logo ? current : { ...current, [key]: logo }));
      });
    }
    return () => {
      live = false;
    };
  }, [logos]);
  return cleaned;
}

/** Fisher–Yates over a copy, seeded by Math.random once per mount. */
function shuffleKeys(keys: string[]): string[] {
  const out = [...keys];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function LogoGrid({
  order,
  cleaned,
  mono,
}: {
  /** Logos in shuffled order; cells cycle through it so no row or column repeats a league. */
  order: string[];
  cleaned: Record<string, CleanedLogo>;
  mono: boolean;
}) {
  if (!order.length) return null;
  return (
    <div
      className="grid"
      style={{
        gridTemplateColumns: `repeat(auto-fill, minmax(${GRID_CELL}px, 1fr))`,
        gridAutoRows: `${GRID_CELL}px`,
      }}
    >
      {Array.from({ length: GRID_CELLS }, (_, index) => {
        const key = order[index % order.length];
        const logo = cleaned[key];
        return (
          <div key={index} className="grid place-items-center p-2">
            <img
              src={logo.url}
              alt=""
              draggable={false}
              className={cn(
                "h-full w-full object-contain",
                mono
                  ? logo.safe
                    ? "opacity-[0.2] brightness-0 invert"
                    : "opacity-[0.28] grayscale"
                  : "opacity-90",
              )}
            />
          </div>
        );
      })}
    </div>
  );
}

const HERO_OVERHANG = 150; // px the hero wall runs past the bottom of the hero while fading out

export function LogoWall({
  logos,
  height = 820,
  variant = "page",
  className,
  fadeFromTop = false,
}: {
  /** key -> image URL. Every key becomes one logo type in the wall. */
  logos: Record<string, string>;
  /** "page": fixed height, sits behind the whole page. "hero": fills its parent (put it inside
   *  the hero, after the hero's background and before its content) and fades out just below it. */
  height?: number;
  variant?: "page" | "hero";
  /** Extra classes for the wall's outer box, e.g. a negative translate to tuck it up behind the nav. */
  className?: string;
  /** Start fading immediately at the top instead of holding full strength first. */
  fadeFromTop?: boolean;
}) {
  const cleaned = useCleanedLogos(logos);
  const colorRef = useRef<HTMLDivElement>(null);
  const keys = Object.keys(logos).filter((key) => cleaned[key]);
  // Shuffle once per logo set (and mount) so the wall isn't banded into columns
  // of the same league. Both layers share this order, so the colour reveal stays
  // aligned with the monochrome wall underneath.
  const order = useMemo(() => shuffleKeys(keys), [keys.join("|")]);

  useEffect(() => {
    const el = colorRef.current;
    if (!el) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pointer = { x: 0, y: 0, inside: false };
    const blobs = FOLLOW.map(() => ({ x: -9999, y: -9999 }));
    let strength = 0;
    let raf = 0;
    let running = false;

    const setMask = (value: string) => {
      el.style.setProperty("mask-image", value);
      el.style.setProperty("-webkit-mask-image", value);
    };

    const tick = () => {
      const rect = el.getBoundingClientRect();
      const tx = pointer.x - rect.left;
      const ty = pointer.y - rect.top;
      if (strength < 0.01 && pointer.inside) {
        for (const blob of blobs) {
          blob.x = tx;
          blob.y = ty;
        }
      }

      let delta = 0;
      blobs.forEach((blob, index) => {
        const follow = reduceMotion ? 1 : FOLLOW[index];
        const dx = (tx - blob.x) * follow;
        const dy = (ty - blob.y) * follow;
        blob.x += dx;
        blob.y += dy;
        delta = Math.max(delta, Math.abs(dx), Math.abs(dy));
      });

      const goal = pointer.inside ? 1 : 0;
      const grow = (goal - strength) * (reduceMotion ? 1 : 0.12);
      strength += grow;

      const radius = REVEAL_RADIUS * strength;
      const layers = blobs
        .map((blob, index) => {
          const r = radius * BLOB_SCALE[index];
          if (r < 1) return null;
          const solid = Math.max(0, r - REVEAL_FEATHER);
          return `radial-gradient(circle ${r}px at ${blob.x}px ${blob.y}px, #000 ${solid}px, transparent ${r}px)`;
        })
        .filter((layer): layer is string => layer !== null);
      if (radius >= 1) {
        const anchor = blobs[0];
        for (const splash of SPLASHES) {
          const r = radius * splash.scale;
          if (r < 1) continue;
          const solid = Math.max(0, r - REVEAL_FEATHER * 0.65);
          layers.push(
            `radial-gradient(circle ${r}px at ${anchor.x + splash.x}px ${anchor.y + splash.y}px, #000 ${solid}px, transparent ${r}px)`,
          );
        }
      }
      setMask(layers.length ? layers.join(", ") : NO_MASK);

      if (delta > 0.3 || Math.abs(goal - strength) > 0.01) {
        raf = requestAnimationFrame(tick);
      } else {
        running = false; // settled: stop burning frames until the next move or scroll
        if (!pointer.inside) setMask(NO_MASK);
      }
    };

    const kick = () => {
      if (running) return;
      running = true;
      raf = requestAnimationFrame(tick);
    };
    const onMove = (event: PointerEvent) => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.inside = true;
      kick();
    };
    const onLeave = () => {
      pointer.inside = false;
      kick();
    };
    const onUp = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") onLeave();
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", onUp, { passive: true });
    window.addEventListener("scroll", kick, { passive: true });
    window.addEventListener("blur", onLeave);
    document.documentElement.addEventListener("pointerleave", onLeave);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("scroll", kick);
      window.removeEventListener("blur", onLeave);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  const hero = variant === "hero";
  // Hero: full strength over the hero, then a slow fade that finishes well below it.
  const fade = fadeFromTop
    ? "linear-gradient(to bottom, #000 0, transparent 100%)"
    : hero
      ? `linear-gradient(to bottom, #000 0, #000 calc(100% - ${HERO_OVERHANG + 90}px), transparent 100%)`
      : "linear-gradient(to bottom, #000 30%, transparent)";
  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-x-0 top-0 overflow-hidden",
        !hero && "-z-10",
        className,
      )}
      style={{
        height: hero ? `calc(100% + ${HERO_OVERHANG}px)` : height,
        maskImage: fade,
        WebkitMaskImage: fade,
      }}
    >
      <div className="absolute inset-0">
        <LogoGrid order={order} cleaned={cleaned} mono />
      </div>
      <div
        ref={colorRef}
        className="absolute inset-0"
        style={{ maskImage: NO_MASK, WebkitMaskImage: NO_MASK }}
      >
        <LogoGrid order={order} cleaned={cleaned} mono={false} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Picking logos for the Live TV page
// ---------------------------------------------------------------------------

/** Networks to look for first, in priority order, with how many channels each may fill. */
const ICONIC: Array<[string, number]> = [
  ["abc news", 1],
  ["abc", 2],
  ["cnn", 2],
  ["bbc news", 1],
  ["bbc", 2],
  ["nbc", 2],
  ["cbs", 2],
  ["fox news", 1],
  ["fox", 2],
  ["sky news", 1],
  ["al jazeera", 1],
  ["france 24", 1],
  ["euronews", 1],
  ["dw", 1],
  ["nhk", 1],
  ["cnbc", 1],
  ["bloomberg", 1],
  ["espn", 1],
  ["hbo", 1],
  ["discovery", 1],
  ["national geographic", 1],
  ["mtv", 1],
  ["pbs", 1],
  ["tf1", 1],
  ["rai", 1],
  ["zdf", 1],
  ["ard", 1],
  ["cctv", 1],
  ["arirang", 1],
  ["trt", 1],
  ["telemundo", 1],
  ["univision", 1],
  ["nickelodeon", 1],
  ["cartoon network", 1],
  ["disney", 1],
];

function wordMatch(term: string): RegExp {
  // Terms above are plain letters, digits and spaces, so no escaping is needed.
  return new RegExp(`(^|[^a-z0-9])${term}([^a-z0-9]|$)`, "i");
}

/** Iconic networks first (ABC, ABC News, CNN, BBC...), then any other channel that has a logo. */
export function pickChannelLogos(channels: LiveChannel[], limit = 28): Record<string, string> {
  const picked: Record<string, string> = {};
  const usedUrls = new Set<string>();
  const take = (channel: LiveChannel): boolean => {
    const logo = channelLogo(channel);
    if (!logo || usedUrls.has(logo) || picked[channel.id]) return false;
    picked[channel.id] = logo;
    usedUrls.add(logo);
    return true;
  };

  for (const [term, max] of ICONIC) {
    const pattern = wordMatch(term);
    let found = 0;
    for (const channel of channels) {
      if (found >= max || Object.keys(picked).length >= limit) break;
      if (pattern.test(channel.name) && take(channel)) found += 1;
    }
  }
  for (const channel of channels) {
    if (Object.keys(picked).length >= limit) break;
    take(channel);
  }
  return picked;
}
