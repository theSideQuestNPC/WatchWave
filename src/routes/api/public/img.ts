// Server-side image proxy used by the hero's ambient-theme extractor.
//
// Reading a third-party CDN image into a canvas is unreliable: the request has
// to be made in CORS mode, and browsers refuse to reuse an already-cached
// non-CORS copy of the same URL (COEP `require-corp` on our own pages makes
// this stricter still). The result was that colour extraction silently failed
// and the hero fell back to one flat colour.
//
// Serving the artwork from our own origin removes CORS from the picture
// entirely: a same-origin image is never blocked and never taints the canvas.
import { createFileRoute } from "@tanstack/react-router";

/** Only the artwork CDNs the app actually renders may be proxied. */
const ALLOWED_HOSTS = new Set(["image.tmdb.org", "s4.anilist.co", "r2.thesportsdb.com"]);
const ALLOWED_TYPES = /^image\/(jpeg|png|webp|avif|gif)$/;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const fail = (status: number, message: string) =>
  new Response(message, { status, headers: { "cache-control": "no-store" } });

async function proxyImage(raw: string | null) {
  if (!raw) return fail(400, "Missing image url.");

  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return fail(400, "Invalid image url.");
  }
  if (target.protocol !== "https:" || !ALLOWED_HOSTS.has(target.hostname)) {
    return fail(400, "Image host is not allowed.");
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const upstream = await fetch(target, {
        headers: { accept: "image/*" },
        signal: controller.signal,
      });

      const contentType = (upstream.headers.get("content-type") || "").split(";")[0].trim();
      if (!upstream.ok || !upstream.body || !ALLOWED_TYPES.test(contentType)) {
        return fail(502, "Image is unavailable.");
      }

      const declaredLength = Number(upstream.headers.get("content-length"));
      if (Number.isFinite(declaredLength) && declaredLength > MAX_IMAGE_BYTES) {
        await upstream.body.cancel();
        return fail(502, "Image is too large.");
      }

      const reader = upstream.body.getReader();
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > MAX_IMAGE_BYTES) {
          await reader.cancel();
          return fail(502, "Image is too large.");
        }
        chunks.push(value);
      }
      const body = new Uint8Array(totalBytes);
      let offset = 0;
      for (const chunk of chunks) {
        body.set(chunk, offset);
        offset += chunk.byteLength;
      }

      return new Response(body, {
        status: 200,
        headers: {
          "content-type": contentType,
          // Artwork for a given id never changes, so it is safe to cache hard.
          "cache-control": "public, max-age=604800, s-maxage=31536000, immutable",
        },
      });
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    return fail(502, "Image is unavailable.");
  }
}

export const Route = createFileRoute("/api/public/img")({
  server: {
    handlers: {
      GET: ({ request }) => proxyImage(new URL(request.url).searchParams.get("u")),
    },
  },
});
