import { createFileRoute } from "@tanstack/react-router";

// Fixed public feed only: never forward caller URLs, cookies or authorization.
export const Route = createFileRoute("/api/public/live-feed")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const params = new URL(request.url).searchParams;
        const feed = params.get("feed");
        if (feed !== "manifest" && feed !== "epg") {
          return Response.json({ error: "Invalid live feed." }, { status: 400 });
        }
        const target = new URL(`/embed/${feed}.json`, "https://zlive.st");
        if (feed === "epg" && params.get("full") === "1") target.searchParams.set("full", "1");
        try {
          const response = await fetch(target, {
            headers: { accept: "application/json" },
            signal: AbortSignal.timeout(8000),
            redirect: "error",
          });
          if (!response.ok) throw new Error("Live feed unavailable");
          const data: unknown = await response.json();
          return Response.json(data, { headers: { "cache-control": "public, max-age=120" } });
        } catch {
          return Response.json({ error: "Live listings are temporarily unavailable." }, {
            status: 502, headers: { "cache-control": "no-store" },
          });
        }
      },
    },
  },
});