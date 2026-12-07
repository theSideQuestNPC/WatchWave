import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { visualizer } from "rollup-plugin-visualizer";

export default defineConfig({
  // Bundle visualiser — only for `npm run build:analyze` (via scripts/build-analyze.mjs),
  // so normal builds are byte-identical to before. Output goes to .tanstack/
  // (already gitignored) rather than the repo root, and the script mkdirs it.
  plugins: process.env.ANALYZE
    ? [visualizer({ filename: ".tanstack/stats.html", gzipSize: true, brotliSize: true })]
    : [],
  tanstackStart: {
    server: { entry: "server" },
  },
  vite: {
    // NOTE: do NOT set a relative `base` (e.g. "./"). TanStack Start derives
    // the server-function endpoint prefix from `base`, so "./" produced
    // "/./_serverFn/" on the server while the browser posted to "/_serverFn/",
    // making every server function (sign-up username check, account deletion)
    // return 500. Keep the default absolute base.
    // Maximum-compat client bundle for old TV browsers (Fire TV Silk,
    // Android TV Chrome, kiosk WebViews often stuck at Chromium 55–70).
    // es2017 keeps native async/await (no regenerator bloat) while
    // transpiling class fields, private methods, optional chaining,
    // nullish coalescing, and logical-assignment down to forms every
    // Chromium 60+ engine understands. cssTarget chrome61 rewrites
    // modern CSS (e.g. `:where()`, aspect-ratio, oklch) to legacy
    // equivalents so styles actually apply on the TV.
    build: {
      target: "chrome61",
      cssTarget: "chrome61",
      // Lightning CSS minifier down-converts modern CSS Tailwind v4 emits
      // (oklch colours, nesting, @property, :where, cascade layers) to a
      // form Chromium 60–70 TV browsers understand — esbuild's minifier
      // would leave those features intact and the styles would silently
      // drop on old TVs.
      cssMinify: "lightningcss",
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (id.includes("node_modules")) {
              // Core React + Router — always needed, keep in main chunk
              if (
                id.includes("react") ||
                id.includes("@tanstack/react-router") ||
                id.includes("@tanstack/react-start")
              ) {
                return "vendor-core";
              }
              // React Query / data fetching
              if (id.includes("@tanstack/react-query")) {
                return "vendor-query";
              }
              // UI component library (Radix)
              if (id.includes("@radix-ui")) {
                return "vendor-ui";
              }
              // Firebase + Supabase (auth, only needed after hydration)
              if (id.includes("firebase") || id.includes("@supabase")) {
                return "vendor-auth";
              }
              // Lucide icons — only needed in interactive components
              if (id.includes("lucide-react")) {
                return "vendor-icons";
              }
            }
          },
        },
      },
    },
    css: {
      lightningcss: {
        targets: {
          chrome: 61 << 16,
          safari: 11 << 16,
          firefox: 60 << 16,
        },
      },
    },
    optimizeDeps: {
      exclude: ["@sqlite.org/sqlite-wasm"],
    },
    server: {
      // The desktop shell loads http://localhost:8080 by default (see
      // watchwave/electron/config.ts), so the dev server must serve that port.
      // During local testing we pin it explicitly to avoid the "port in use"
      // shuffle that used to land on a stale runner.
      port: 8080,
      proxy: {
        "/streamed-api": {
          target: "https://streamed.pk",
          changeOrigin: true,
          secure: true,
          rewrite: (path: string) => path.replace(/^\/streamed-api/, ""),
        },
        "/zlive-api": {
          target: "https://zlive.st",
          changeOrigin: true,
          secure: true,
          rewrite: (path: string) => path.replace(/^\/zlive-api/, ""),
        },
      },
      headers: {
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "require-corp",
        "Content-Security-Policy":
          "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://www.gstatic.com https://www.google.com https://www.googletagmanager.com https://va.vercel-scripts.com; img-src 'self' data: blob: https:; media-src 'self' blob: https:; frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://www.google.com https://consent.google.com https://consent.youtube.com https://embed.st https://*.embed.st https://embed.vidrift.net https://embed.vidrift.in https://bingr.one https://vidbolt.pro https://peachify.pro https://embed.filmu.in https://player.videasy.net https://111movies.com https://vidcore.org https://www.vidking.net https://vidsrcme.su https://cinesrc.st https://vidsrc.in https://nflixmovies.app https://vidhawk.buzz https://megaplay.buzz https://vidnest.fun https://anime.autoembed.cc https://zlive.st https://streamfree.top https://*.streamfree.top; connect-src 'self' https: wss: ws:;",
      },
    },
  },
});
