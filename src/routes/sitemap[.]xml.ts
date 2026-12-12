import { createFileRoute } from "@tanstack/react-router";

const PUBLIC_PATHS = [
  "/",
  "/movies",
  "/tv",
  "/anime",
  "/explore",
  "/categories",
  "/awards",
  "/sports",
  "/upcoming",
  "/faq",
  "/privacy",
  "/terms",
  "/disclaimer",
];

function sitemapResponse(request: Request): Response {
  const origin = new URL(request.url).origin;
  const urls = PUBLIC_PATHS.map((path) => `  <url><loc>${origin}${path}</loc></url>`).join("\n");
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>`;
  return new Response(body, {
    headers: {
      "content-type": "application/xml; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
}

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: ({ request }) => sitemapResponse(request),
    },
  },
});
