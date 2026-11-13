// =============================================================
// scripts/build-analyze.mjs
// `npm run build:analyze` — a normal production build with the bundle
// visualiser enabled (vite.config checks ANALYZE). Set from a script rather
// than an inline "ANALYZE=1 vite build" so it works on Windows cmd too.
//
// Writes stats.html at the project root; open it in a browser to see what is
// actually inside each chunk.
// =============================================================

import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const viteBin = path.join(ROOT, "node_modules", "vite", "bin", "vite.js");

// The visualiser writes into .tanstack/ (gitignored) — it won't create the dir.
mkdirSync(path.join(ROOT, ".tanstack"), { recursive: true });

const child = spawn(process.execPath, [viteBin, "build"], {
  cwd: ROOT,
  stdio: "inherit",
  env: { ...process.env, ANALYZE: "1" },
});

child.on("exit", (code) => {
  if (code === 0) console.log("\n[analyze] report written to .tanstack/stats.html");
  process.exit(code ?? 0);
});
