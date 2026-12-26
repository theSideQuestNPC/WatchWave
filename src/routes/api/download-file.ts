// =============================================================
// /api/download-file — streaming pass-through for resolved downloads.
//
// The file hosts answer only requests that carry their own `Referer`. A
// browser navigating from our origin sends its own referrer and gets a 403,
// so the anchor points here and this route adds the header and streams the
// object back, byte for byte, as an attachment. Nothing is buffered.
//
// The caller only ever supplies a URL; the allowlist (and the referer each
// host wants) lives in `@/lib/fileHosts`. Redirects are followed manually so
// every hop is checked against that allowlist too — following them blindly
// let an allowed host bounce the Worker to any destination it liked.
//
// Byte ranges are forwarded so a download manager can resume, and the
// upstream is never asked for more than MAX_BYTES. The Range header must
// reach the host: a runtime that strips it answers every signed r2 read with
// the whole object (or refuses it), which is why the request is built here and
// never rewritten on its way out.
//
// No query parameter is ever decoded, re-encoded, reordered or dropped: the
// r2 URLs are SigV4 signed, and one reordered parameter is a 403.
//
// Query params:
//   u    — the resolved object URL (https, on an allowlisted host)
//   name — the download filename
// =============================================================

import { createFileRoute } from "@tanstack/react-router";
import { fetchPublic, refererForUrl } from "@/lib/fileHosts";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

/**
 * A sanity ceiling only: 4K remuxes legitimately run past 50 GB, so this must
 * never reject a real release. Abuse is bounded by the request rate limit, not
 * by refusing large files.
 */
const MAX_BYTES = 200 * 1024 ** 3;
/** A chain of redirects is normal once; more than this is a loop. */
const MAX_HOPS = 3;
const TIMEOUT_MS = 60_000;
/** HLS playlist/segment reads: fail fast instead of holding the response. */
const HLS_TIMEOUT_MS = 15_000;

/**
 * The worker runs on a runtime that has `AbortSignal.timeout` (Node 18+ and
 * Cloudflare's nodejs_compat). The manual controller is a fallback, not an
 * alternative: without a timeout a stalled file host holds the response open
 * until the platform kills it, and the ranged read below never returns.
 */
function deadline(ms: number): AbortSignal {
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    return AbortSignal.timeout(ms);
  }
  const controller = new AbortController();
  setTimeout(() => controller.abort(new Error("timeout")), ms);
  return controller.signal;
}

function safeName(value: string | null): string {
  const cleaned = (value || "video.mkv").replace(/[^\w .()-]+/g, "_").trim();
  // Media only: the caller picks this, and an .exe must never download from our origin.
  return cleaned && /\.(mkv|mp4|m4v|webm|avi|ts|srt|vtt)$/i.test(cleaned) ? cleaned.slice(0, 160) : "video.mkv";
}

function fail(message: string, status: number) {
  return new Response(message, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}

/** Never echo a text/html content type: the body is a video, not a document. */
function videoType(upstream: string | null): string {
  const type = (upstream || "").split(";")[0].trim().toLowerCase();
  if (type.startsWith("video/") || type === "application/octet-stream") return type;
  return "application/octet-stream";
}

async function dropBody(response: Response) {
  if (!response.body) return;
  try {
    await response.body.cancel();
  } catch {
    /* already consumed or locked */
  }
}

/**
 * Fetch the destination, following redirects by hand so each new hop is
 * checked against the allowlist. Returns the first non-redirect answer.
 */
async function openUpstream(start: URL, range: string | null): Promise<Response> {
  let current = start;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const referer = refererForUrl(current);
    if (!referer) return fail("Unsupported file host.", 400);

    const headers: Record<string, string> = { "user-agent": UA, accept: "*/*", referer };
    if (range) headers.range = range;

    let upstream: Response;
    try {
      upstream = await fetch(current.toString(), {
        headers,
        redirect: "manual",
        signal: deadline(TIMEOUT_MS),
      });
    } catch {
      return fail("Could not reach the file host.", 502);
    }

    if (upstream.status >= 300 && upstream.status < 400) {
      const location = upstream.headers.get("location");
      await dropBody(upstream);
      if (!location) return fail("File host redirect is missing a target.", 502);
      let next: URL;
      try {
        next = new URL(location, current);
      } catch {
        return fail("File host redirect is invalid.", 502);
      }
      current = next;
      continue;
    }

    return upstream;
  }
  return fail("File host redirects too many times.", 502);
}

/** Pixel bytes for a segment that really is a picture, not a container. */
function looksLikeImage(bytes: Uint8Array): boolean {
  return (
    (bytes[0] === 0x89 && bytes[1] === 0x50) ||
    (bytes[0] === 0xff && bytes[1] === 0xd8) ||
    (bytes[0] === 0x47 && bytes[1] === 0x49)
  );
}

/** Concatenate byte arrays without assuming Buffer exists in the runtime. */
function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/**
 * vidvault wraps each MPEG-TS segment in a 1x1 PNG: a stub IHDR/IDAT, then the
 * video bytes in a private `tsDa` chunk, then IEND. Proxied as-is it saved a
 * picture; skipped as an image (the old guard) it saved a zero-byte file.
 * Everything else is passed through untouched.
 */
function unwrapSegment(input: Uint8Array): Uint8Array {
  const isPng =
    input.length > 8 &&
    input[0] === 0x89 &&
    input[1] === 0x50 &&
    input[2] === 0x4e &&
    input[3] === 0x47;
  if (!isPng) return input;

  const parts: Uint8Array[] = [];
  let offset = 8;
  while (offset + 8 <= input.length) {
    const length =
      ((input[offset] << 24) |
        (input[offset + 1] << 16) |
        (input[offset + 2] << 8) |
        input[offset + 3]) >>>
      0;
    const type = String.fromCharCode(
      input[offset + 4],
      input[offset + 5],
      input[offset + 6],
      input[offset + 7],
    );
    const start = offset + 8;
    const end = start + length;
    if (end > input.length) break;
    if (type === "tsDa") parts.push(input.subarray(start, end));
    offset = end + 4;
  }
  return parts.length > 0 ? concatBytes(parts) : input;
}

/**
 * HLS mode: fetch the playlist (or the highest variant of a master), then
 * stream every segment back-to-back as one MPEG-TS download. MPEG-TS
 * segments concatenate byte-for-byte, so the result is a single playable
 * .ts file instead of the .m3u8 text a plain proxy would save.
 */
async function streamHls(target: URL, name: string | null): Promise<Response> {
  const referer = refererForUrl(target);
  if (!referer) return fail("Unsupported file host.", 400);

  const headers: Record<string, string> = {
    "user-agent": UA,
    accept: "*/*",
    referer,
    origin: "https://vidvault.to",
  };

  const load = async (url: URL): Promise<string | null> => {
    try {
      const res = await fetchPublic(url, { headers, signal: deadline(HLS_TIMEOUT_MS) });
      if (!res?.ok) return null;
      return await res.text();
    } catch {
      return null;
    }
  };

  /** One segment, container unwrapped; null when nothing playable came back. */
  const loadSegment = async (url: URL): Promise<Uint8Array | null> => {
    try {
      const res = await fetchPublic(url, { headers, signal: deadline(HLS_TIMEOUT_MS) });
      if (!res?.ok || !res.body) return null;
      const bytes = unwrapSegment(new Uint8Array(await res.arrayBuffer()));
      if (bytes.length === 0 || looksLikeImage(bytes)) return null;
      return bytes;
    } catch {
      return null;
    }
  };

  let playlist = await load(target);
  if (!playlist) return fail("Playlist could not be read.", 502);

  // A master names renditions; follow the highest-bandwidth one.
  if (/#EXT-X-STREAM-INF/i.test(playlist)) {
    const variants = [...playlist.matchAll(/#EXT-X-STREAM-INF:([^\n]*)\n\s*([^\s#][^\n]*)/g)];
    if (variants.length > 0) {
      const best = variants
        .map((m) => ({ bandwidth: Number(/BANDWIDTH=(\d+)/i.exec(m[1])?.[1] ?? 0), uri: m[2].trim() }))
        .sort((a, b) => b.bandwidth - a.bandwidth)[0];
      const media = await load(new URL(best.uri, target));
      if (media) playlist = media;
    }
  }

  const urls: URL[] = [];
  for (const segment of playlist.split("\n")) {
    const line = segment.trim();
    if (!line || line.startsWith("#")) continue;
    try {
      urls.push(new URL(line, target));
    } catch {
      /* an unusable line is not worth failing the download over */
    }
  }
  if (urls.length === 0) return fail("Playlist has no segments.", 502);

  // Read the opening segment before answering. A host that only returns
  // pictures (or stalls every read) used to leave the response open with no
  // headers and no bytes for as long as the playlist was long.
  let cursor = 0;
  let opening: Uint8Array | null = null;
  while (!opening && cursor < Math.min(3, urls.length)) {
    opening = await loadSegment(urls[cursor++]);
  }
  if (!opening) return fail("Playlist has no readable segments.", 502);
  const firstChunk = opening;

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        controller.enqueue(firstChunk);
        for (; cursor < urls.length; cursor++) {
          const bytes = await loadSegment(urls[cursor]);
          if (bytes) controller.enqueue(bytes);
        }
      } finally {
        controller.close();
      }
    },
  });

  const filename = `${safeName(name).replace(/\.\w{2,4}$/i, "") || "video"}.ts`;
  return new Response(body, {
    headers: {
      "content-type": "video/mp2t",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

async function handle(request: Request, head = false) {
  const params = new URL(request.url).searchParams;
  const raw = params.get("u") ?? "";

  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return fail("Bad file URL.", 400);
  }
  if (!refererForUrl(target)) return fail("Unsupported file host.", 400);

  if (params.get("hls") === "1") {
    if (head) return fail("HLS downloads do not support HEAD.", 405);
    return streamHls(target, params.get("name"));
  }

  const range = head ? null : request.headers.get("range");
  const upstream = await openUpstream(target, range);

  // A status the host itself chose to fail with is reported as-is in the log
  // and answered as a 502: this route only ever streams a complete object.
  if (upstream.status !== 200 && upstream.status !== 206) {
    await dropBody(upstream);
    return fail(`File host answered ${upstream.status}.`, 502);
  }
  if (!upstream.body) return fail("File host returned an empty body.", 502);

  const declared = Number(upstream.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > MAX_BYTES) {
    await dropBody(upstream);
    return fail("That file is too large to proxy.", 413);
  }

  const status = upstream.status === 206 ? 206 : 200;
  const headers = new Headers({
    "content-type": videoType(upstream.headers.get("content-type")),
    "content-disposition": `attachment; filename="${safeName(params.get("name"))}"`,
    "accept-ranges": "bytes",
    // The URLs are resolved per request and gated by a referrer; never cached.
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  const length = upstream.headers.get("content-length");
  if (length) headers.set("content-length", length);
  const contentRange = upstream.headers.get("content-range");
  if (contentRange) headers.set("content-range", contentRange);

  // A HEAD only needs the metadata: drop the body instead of streaming it.
  if (head) {
    await dropBody(upstream);
    return new Response(null, { status, headers });
  }

  return new Response(upstream.body, { status, headers });
}

export const Route = createFileRoute("/api/download-file")({
  server: {
    handlers: {
      GET: async ({ request }) => handle(request),
      HEAD: async ({ request }) => handle(request, true),
    },
  },
});
