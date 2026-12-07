// =============================================================
// scripts/optimize-images.mjs
// Generate right-sized WebP versions of the boot-splash logos.
//
// Source PNGs are exported at full canvas size, but each logo is rendered at a
// few hundred px at most, so shipping the full-size art costs hundreds of KiB
// for no visible benefit. Targets below are 2x the largest CSS clamp each logo
// is rendered at, so they stay crisp on large screens without the oversized
// payload. The brand icons live in public/assets/.
//
// The outputs are committed to /public so the dev server always has them
// (prebuild only runs on `npm run build`); the prebuild hook re-syncs them.
// =============================================================

import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC = path.join(ROOT, "public");

/** [source PNG, output WebP, target width in px] */
const JOBS = [
  ["logos/rift.png", "logos/rift-480.webp", 480], // clamp(7rem, 28vw, 15rem) = 240px @2x
];

let sharp;
try {
  ({ default: sharp } = await import("sharp"));
} catch {
  // The generated files are committed, so a missing sharp must never break a
  // build — fall back to whatever is already in /public.
  console.warn("[images] sharp unavailable — keeping the committed .webp files as-is.");
  process.exit(0);
}

await mkdir(PUBLIC, { recursive: true });

let totalBefore = 0;
let totalAfter = 0;

for (const [src, out, width] of JOBS) {
  const from = path.join(PUBLIC, src);
  const to = path.join(PUBLIC, out);

  const info = await sharp(from)
    .resize({ width, withoutEnlargement: true })
    .webp({ quality: 82, alphaQuality: 90, effort: 6 })
    .toFile(to);

  const before = (await stat(from)).size;
  const after = (await stat(to)).size;
  totalBefore += before;
  totalAfter += after;

  console.log(
    `[images] ${src} ${(before / 1024).toFixed(1)} KiB -> ${out} ` +
      `${(after / 1024).toFixed(1)} KiB (${info.width}x${info.height})`,
  );
}

console.log(
  `[images] total ${(totalBefore / 1024).toFixed(1)} KiB -> ${(totalAfter / 1024).toFixed(1)} KiB`,
);
