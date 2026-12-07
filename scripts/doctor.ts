#!/usr/bin/env node
/**
 * doctor.ts — prove where the egress chain breaks, per host.
 *
 *   npx tsx scripts/doctor.ts
 *
 * Run from the SAME process/user/env as the app. Do not "fix" anything first.
 * Reads: DNS -> HTTPS (node:https) -> fetch (undici), so the first FAIL line
 * names the layer that is broken instead of blaming six scrapers at once.
 */
import { lookup } from "node:dns/promises";
import { request } from "node:https";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36";

const TARGETS = [
  "example.com",
  "embed.vidrift.net",
  "streamrip.fun",
  "vidvault.to",
  "www.scnsrc.me",
  "4khdhub.one",
  "new1.hdhub4u.limo",
  "greenmotors.club",
];

const PROXY_VARS = [
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "ALL_PROXY",
  "http_proxy",
  "https_proxy",
  "NO_PROXY",
  "no_proxy",
];

function line(label: string, ok: boolean, detail = ""): void {
  console.log(`${ok ? "ok  " : "FAIL"}  ${label}${detail ? `  ${detail}` : ""}`);
}

async function main(): Promise<void> {
  console.log(`node ${process.version}  platform ${process.platform}\n`);

  let proxySeen = false;
  for (const key of PROXY_VARS) {
    const value = process.env[key];
    if (value) {
      proxySeen = true;
      line(`env ${key}`, false, value);
    }
  }
  if (!proxySeen) line("env proxy vars", true, "none set");
  else console.log("      ^ if the proxy is gone, these break every fetch at once\n");

  // undici is not a direct dependency of the app (only of the Electron shell),
  // so its absence is information, not a crash.
  try {
    const undici: any = await import("undici");
    const d = undici.getGlobalDispatcher() as { constructor?: { name?: string } };
    line("global dispatcher", true, d?.constructor?.name ?? "unknown");
  } catch (err) {
    line("global dispatcher", false, `undici unavailable: ${(err as Error).message.slice(0, 60)}`);
  }

  console.log("");
  for (const host of TARGETS) {
    try {
      const { address } = await lookup(host);
      line(`dns ${host}`, true, address);
    } catch (err) {
      line(`dns ${host}`, false, (err as NodeJS.ErrnoException).code ?? (err as Error).message);
      continue;
    }

    const status = await new Promise<string>((done) => {
      const req = request(
        {
          host,
          port: 443,
          path: "/",
          method: "HEAD",
          servername: host,
          headers: { "user-agent": UA, accept: "*/*" },
          timeout: 8000,
        },
        (res) => {
          res.resume();
          done(String(res.statusCode));
        },
      );
      req.on("timeout", () => {
        req.destroy();
        done("TIMEOUT");
      });
      req.on("error", (e) => done((e as NodeJS.ErrnoException).code ?? e.message));
      req.end();
    });
    line(`https ${host}`, /^\d{3}$/.test(status), status);

    const viaFetch = await fetch(`https://${host}/`, {
      headers: { "user-agent": UA },
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    })
      .then((r) => String(r.status))
      .catch((e: Error) =>
        e.name === "TimeoutError" ? "TIMEOUT" : e.message.slice(0, 60),
      );
    line(`fetch ${host}`, /^\d{3}$/.test(viaFetch), viaFetch);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
