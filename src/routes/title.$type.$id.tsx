import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import { useTitleModalActions } from "@/lib/titleModalContext";

// =============================================================
// routes/title.$type.$id.tsx
// Shared links use /title/<type>/<id>, but the full page behind that path was
// removed from the app — anyone opening a shared link landed on a 404. This
// route brings them back: it renders a bare black page and opens the title
// modal (the same popup the in-app cards use) on top of it.
// =============================================================

export const Route = createFileRoute("/title/$type/$id")({
  ssr: false,
  component: TitleDeepLink,
  head: () => ({ meta: [{ title: "Title details — WatchWave" },
      { name: "description", content: "View title details, cast, ratings and watch options on WatchWave." },
      { property: "og:title", content: "Title details — WatchWave" },
      { property: "og:description", content: "View title details, cast, ratings and watch options on WatchWave." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ] }),
});

const KINDS = new Set(["movie", "tv", "anime"]);

function TitleDeepLink() {
  const { type, id } = Route.useParams();
  const { open } = useTitleModalActions();
  const numeric = Number(id);
  const valid = KINDS.has(type) && Number.isFinite(numeric) && numeric > 0;

  useEffect(() => {
    if (valid) open(type, numeric);
    // open() is stable; the modal is idempotent per title, so this opening
    // once per mounted link is all that's needed.
  }, [valid, type, numeric, open]);

  if (!valid) {
    return (
      <main className="min-h-screen grid place-items-center bg-black text-white">
        <div className="text-center">
          <h1 className="text-3xl font-display font-bold">Title not found</h1>
          <p className="mt-2 text-white/60 text-sm">
            That link doesn't point to a movie, show or anime.
          </p>
        </div>
      </main>
    );
  }

  // Bare backdrop — the title modal renders over it via its own portal.
  return <main className="min-h-screen bg-black" />;
}
