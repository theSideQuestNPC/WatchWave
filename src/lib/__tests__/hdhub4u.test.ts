import { Buffer } from "node:buffer";
import { expect, test } from "bun:test";
import { isProxyableUrl } from "../fileHosts";
import { resolve, toPoolRow } from "../hdhub4u";

test("resolves HubCDN's encoded R2.dev redirect to a proxyable media row", async () => {
  const originalFetch = globalThis.fetch;
  const objectUrl = "https://pub-49bc80d5bfe4414dade93b4212e38c77.r2.dev/media";
  const landingUrl = `https://hubcdn.club/dl/?link=${objectUrl}`;
  const encoded = Buffer.from(landingUrl).toString("base64");
  const redirectUrl = `https://inventoryidea.com/?r=${encoded}`;

  globalThis.fetch = async () => new Response(`<script>var reurl = "${redirectUrl}";</script>`);

  try {
    const resolved = await resolve({
      url: "https://hubcdn.club/file/abc123",
      label: "720p",
      rawLabel: "720p",
      host: "hubcdn",
      kind: "download",
      quality: "720p",
      codec: "unknown",
      sizeBytes: null,
    });

    expect(resolved.state).toBe("ok");
    expect(resolved.finalUrl).toBe(objectUrl);
    expect(isProxyableUrl(objectUrl)).toBe(true);
    expect(toPoolRow(resolved, "https://new17.hdhub4u.cl/post/")?.url).toContain(
      "/api/download-file?u=",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
