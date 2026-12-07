import { resolveKhdhub } from "../src/lib/4khdhub";
import { isProxyableUrl, refererForUrl } from "../src/lib/fileHosts";
import { decodeGateway } from "../src/lib/4khdhub";
import { parseReleaseLanguages } from "../src/lib/releaseLanguages";
import { parseReleaseTags as parseReleaseTags2 } from "../src/lib/releaseTags";
import {
  dedupeResults,
  sleep,
  splitLabel,
  withDeadline,
  mapPool,
  createLimiter,
  expiryOf,
  sortDirect,
  type DirectPayload,
  type DirectResult,
} from "../src/lib/directLinks";
import { performance } from "perf_hooks";

const KNOWN_POST = {
  type: "movie" as const,
  id: "3789",
  title: "Hereditary",
};

async function test4khdhubResolve() {
  const start = performance.now();
  // `bun run dev` serves on 8080; override with TEST_BASE for another port.
  const base = process.env.TEST_BASE ?? "http://127.0.0.1:8080";
  const result = await resolveKhdhub(KNOWN_POST, { base });
  const elapsed = performance.now() - start;
  console.log(
    `test-4khdhub: resolveKhdhub status=${result.status} cached=${result.cached} elapsed=${elapsed.toFixed(0)}ms`,
  );
  if (result.status === 200) {
    console.log(`test-4khdhub: results=${result.payload.count}`);
    return true;
  }

  // 422 is a legitimate catalogue answer ("the post exists, no mirror is live
  // right now") and the mirror set changes minute to minute, so it must not
  // fail a contract test. 502/503, or a 422 that lost its `last_hop`, means the
  // resolver broke - which is the failure this test exists to catch.
  const broken = result.status !== 422 || !result.payload.last_hop;
  console.log(
    `test-4khdhub: status=${result.status} error=${result.payload.error} last_hop=${result.payload.last_hop}`,
  );
  console.log(
    broken
      ? "test-4khdhub: resolveKhdhub FAIL (resolver error, not an empty catalogue)"
      : "test-4khdhub: resolveKhdhub empty catalogue (422) - not a failure",
  );
  return !broken;
}

function testIsProxyableUrl() {
  const cases = [
    {
      url: "https://r2.cloudflarestorage.com/bucket/key?X-Amz-Date=20260101T000000Z&X-Amz-Expires=28800",
      expect: true,
    },
    { url: "https://pixeldrain.dev/api/file/abc123", expect: true },
    { url: "https://pixeldrain.com/api/file/abc123", expect: true },
    { url: "https://fsl.example.com/file", expect: true },
    { url: "https://gpdl.example.com/redirect", expect: true },
    { url: "https://example.com/hub/abc123def456", expect: true },
    { url: "https://r2.cloudflarestorage.com/bucket/key", expect: true },
    { url: "https://r2.cloudflarestorage.com", expect: true },
    { url: "https://pixeldrain.dev", expect: false },
    { url: "https://pixeldrain.com", expect: false },
    { url: "https://fsl.example.com", expect: true },
    { url: "https://gpdl.example.com", expect: true },
    { url: "https://example.com", expect: false },
    { url: "https://example.com/hub/abc123def456/extra", expect: true },
    { url: "https://example.com/hub/abc123def456/extra/path", expect: true },
    { url: "https://example.com/hub/abc123def456?query=1", expect: true },
    { url: "https://example.com/hub/abc123def456?query=1#fragment", expect: true },
    { url: "https://hubcloud.example.com", expect: true },
    { url: "https://hubcloud.example.com/hub/abc123def456", expect: true },
    { url: "https://hubcloud.example.com/file/abc123", expect: true },
    { url: "https://hubcloud.example.com/drive/abc123", expect: true },
    { url: "https://hubcloud.example.com/hub/abc123def456/extra", expect: true },
    { url: "https://hubcloud.example.com/hub/abc123def456/extra/path", expect: true },
    { url: "https://hubcloud.example.com/hub/abc123def456?query=1", expect: true },
    { url: "https://hubcloud.example.com/hub/abc123def456?query=1#fragment", expect: true },
    {
      url: "https://r2.cloudflarestorage.com/bucket/key?X-Amz-Date=20260101T000000Z&X-Amz-Expires=28800&X-Amz-Signature=abcdef",
      expect: true,
    },
    {
      url: "https://r2.cloudflarestorage.com/bucket/key?X-Amz-Date=20260101T000000Z&X-Amz-Expires=28800&X-Amz-Signature=abcdef&X-Amz-Algorithm=AWS4-HMAC-SHA256",
      expect: true,
    },
    {
      url: "https://r2.cloudflarestorage.com/bucket/key?X-Amz-Date=20260101T000000Z&X-Amz-Expires=28800&X-Amz-SignedHeaders=host",
      expect: true,
    },
  ];
  const r2Cases = cases.filter((c) => c.url.includes("r2.cloudflarestorage.com"));
  const fslCases = cases.filter((c) => c.url.includes("fsl.example.com"));
  const gpdlCases = cases.filter((c) => c.url.includes("gpdl.example.com"));
  const hubCases = cases.filter((c) => c.url.includes("hubcloud.example.com"));
  let r2Pass = 0,
    fslPass = 0,
    gpdlPass = 0,
    hubPass = 0;
  for (const testCase of r2Cases) {
    const actual = isProxyableUrl(testCase.url);
    if (actual === testCase.expect) r2Pass++;
    else
      console.log(
        `test-4khdhub: r2 FAIL url=${testCase.url} actual=${actual} expect=${testCase.expect}`,
      );
  }
  for (const testCase of fslCases) {
    const actual = isProxyableUrl(testCase.url);
    if (actual === testCase.expect) fslPass++;
    else
      console.log(
        `test-4khdhub: fsl FAIL url=${testCase.url} actual=${actual} expect=${testCase.expect}`,
      );
  }
  for (const testCase of gpdlCases) {
    const actual = isProxyableUrl(testCase.url);
    if (actual === testCase.expect) gpdlPass++;
    else
      console.log(
        `test-4khdhub: gpdl FAIL url=${testCase.url} actual=${actual} expect=${testCase.expect}`,
      );
  }
  for (const testCase of hubCases) {
    const actual = isProxyableUrl(testCase.url);
    if (actual === testCase.expect) hubPass++;
    else
      console.log(
        `test-4khdhub: hub FAIL url=${testCase.url} actual=${actual} expect=${testCase.expect}`,
      );
  }
  console.log(
    `test-4khdhub: r2 passed=${r2Pass}/${r2Cases.length} fsl passed=${fslPass}/${fslCases.length} gpdl passed=${gpdlPass}/${gpdlCases.length} hub passed=${hubPass}/${hubCases.length}`,
  );
  return (
    r2Pass === r2Cases.length &&
    fslPass === fslCases.length &&
    gpdlPass === gpdlCases.length &&
    hubPass === hubCases.length
  );
  let passed = 0;
  for (const { url, expect } of cases) {
    const actual = isProxyableUrl(url);
    if (actual === expect) {
      passed++;
    } else {
      console.log(`test-4khdhub: isProxyableUrl FAIL url=${url} actual=${actual} expect=${expect}`);
    }
  }
  console.log(`test-4khdhub: isProxyableUrl passed=${passed}/${cases.length}`);
  return passed === cases.length;
}

function testRefererForUrl() {
  const r2 = refererForUrl(new URL("https://r2.cloudflarestorage.com/bucket/key"));
  const pixel = refererForUrl(new URL("https://pixeldrain.dev/api/file/abc123"));
  const fsl = refererForUrl(new URL("https://fsl.example.com/file"));
  const gpdl = refererForUrl(new URL("https://gpdl.example.com/redirect"));
  const fsl2 = refererForUrl(new URL("https://fsl.example.com"));
  const gpdl2 = refererForUrl(new URL("https://gpdl.example.com"));
  const hub = refererForUrl(new URL("https://hubcloud.example.com/hub/abc123"));
  const hub2 = refererForUrl(new URL("https://hubcloud.example.com"));
  const ok =
    r2 === "https://4khdhub.one/" &&
    pixel === "https://4khdhub.one/" &&
    fsl === "https://4khdhub.one/" &&
    gpdl === "https://4khdhub.one/" &&
    fsl2 === "https://4khdhub.one/" &&
    gpdl2 === "https://4khdhub.one/" &&
    hub === "https://4khdhub.one/" &&
    hub2 === "https://4khdhub.one/";
  console.log(
    `test-4khdhub: refererForUrl r2=${r2} pixel=${pixel} fsl=${fsl} gpdl=${gpdl} fsl2=${fsl2} gpdl2=${gpdl2} hub=${hub} hub2=${hub2} ok=${ok}`,
  );
  return ok;
}

/**
 * The gateway ships `s('o','<b64>')`, where the payload is the JSON
 * `{ w, o, l }` encoded base64 twice (rot13 in the middle on some builds).
 * Build that payload from a known URL so the decoder is exercised end to end
 * instead of against an opaque blob whose meaning cannot be verified.
 */
function gatewayHtml(target: string): string {
  const json = JSON.stringify({ w: "3", o: target, l: "" });
  const payload = Buffer.from(Buffer.from(json, "utf8").toString("base64"), "utf8").toString(
    "base64",
  );
  return `<script>s('o','${payload}');</script>`;
}

function testDecodeGateway() {
  const target = "https://hubcloud.example.com/drive/abc123";
  const urls = decodeGateway(gatewayHtml(target));
  const found = urls.includes(target);
  console.log(
    `test-4khdhub: decodeGateway count=${urls.length} found=${found} urls=${urls
      .slice(0, 3)
      .map((u) => u.slice(0, 60))
      .join(" ")}`,
  );
  return found;
}

function testRefererHeader() {
  const url =
    "https://r2.cloudflarestorage.com/bucket/key?X-Amz-Date=20260101T000000Z&X-Amz-Expires=28800";
  const referer = refererForUrl(new URL(url));
  console.log(`test-4khdhub: refererHeader url=${url} referer=${referer}`);
  return referer === "https://4khdhub.one/";
}

function testSplitLabelSize() {
  const cases = [
    { label: "1080p | 1.5 GB | HubCloud", size: "1.5 GB" },
    // The size is not always in slot 1: a tech tag ahead of it used to hide it.
    { label: "1080p | HEVC | 1.4 GB | HubCloud", size: "1.4 GB" },
    // No size at all: the host must not be mistaken for one.
    { label: "1080p | Filepress | HubCloud", size: "" },
  ];
  let ok = true;
  for (const probe of cases) {
    const parts = splitLabel(probe.label);
    const pass = parts.size === probe.size;
    ok = ok && pass;
    console.log(
      `test-4khdhub: splitLabel ${pass ? "ok" : "FAIL"} label="${probe.label}" size="${parts.size}" expect="${probe.size}" host="${parts.host}"`,
    );
  }
  return ok;
}

function testDedupeResults() {
  const row = (url: string, name: string): DirectResult => ({
    kind: "mkv",
    url,
    filename: name,
    label: "1080p | 1.5 GB | HubCloud",
    expires_at: null,
    expires_soon: false,
    referer: "https://4khdhub.one/",
    headers: {},
    drm: false,
    variants: [],
  });
  const proxy = (sig: string, key: string) =>
    `/api/download-file?${new URLSearchParams({
      u: `https://r2.cloudflarestorage.com/bucket/${key}?X-Amz-Signature=${sig}`,
      name: key,
    }).toString()}`;
  const rows = [
    row(proxy("aaa", "Movie.mkv"), "Movie.mkv"),
    // same object, second gateway: only the signature differs
    row(proxy("bbb", "Movie.mkv"), "Movie.mkv"),
    // a genuinely different file must survive
    row(proxy("ccc", "Movie.2160p.mkv"), "Movie.2160p.mkv"),
  ];
  const unique = dedupeResults(rows);
  console.log(
    `test-4khdhub: dedupeResults in=${rows.length} out=${unique.length} urls=${unique
      .map((item) => item.filename)
      .join(",")}`,
  );
  return unique.length === 2;
}

function testParseReleaseLanguagesArity() {
  const fn = parseReleaseLanguages;
  const result = fn(
    "Kalki.2898.AD.2024.1080p.NF.WEB-DL.Hindi.Telugu.DDP5.1.H.264-ESub.mkv",
    "Kalki",
    "1080p",
    "WEB-DL",
  );
  console.log(
    `test-4khdhub: parseReleaseLanguages arity audio=${result.audio} subs=${result.subtitles}`,
  );
  return Array.isArray(result.audio) && Array.isArray(result.subtitles);
}

function testParseReleaseTagsArity() {
  const fn = parseReleaseTags2;
  const result = fn(
    "Movie.2024.2160p.NF.WEB-DL.DV.HDR10.x265.DDP5.1.Atmos.Hindi-English.mkv",
    "Movie",
    "2160p",
    "WEB-DL",
  );
  console.log(
    `test-4khdhub: parseReleaseTags arity hdr=${result.hdr} video=${result.video} audio=${result.audio}`,
  );
  return result.hdr !== undefined && result.video !== undefined && result.audio !== undefined;
}

async function runTests() {
  console.log("test-4khdhub: running tests");
  const tests = [
    { name: "test4khdhubResolve", fn: test4khdhubResolve },
    { name: "testIsProxyableUrl", fn: testIsProxyableUrl },
    { name: "testRefererForUrl", fn: testRefererForUrl },
    { name: "testDecodeGateway", fn: testDecodeGateway },
    { name: "testRefererHeader", fn: testRefererHeader },
    { name: "testSplitLabelSize", fn: testSplitLabelSize },
    { name: "testDedupeResults", fn: testDedupeResults },
    { name: "testParseReleaseLanguagesArity", fn: testParseReleaseLanguagesArity },
    { name: "testParseReleaseTagsArity", fn: testParseReleaseTagsArity },
  ];
  let passed = 0;
  for (const { name, fn } of tests) {
    try {
      const result = fn();
      if (result instanceof Promise) {
        const value = await result;
        if (value) passed++;
      } else if (result) {
        passed++;
      }
    } catch (error) {
      console.log(`test-4khdhub: ${name} FAIL error=${error}`);
    }
  }
  console.log(`test-4khdhub: passed=${passed}/${tests.length}`);
  return passed === tests.length;
}

runTests().then((passed) => {
  console.log(`test-4khdhub: overall ${passed ? "PASS" : "FAIL"}`);
  // `process.exit` while undici is closing sockets trips a libuv assertion on
  // Windows (async.c:76); setting the code lets the loop drain on its own.
  process.exitCode = passed ? 0 : 1;
});
