// =============================================================
// routes/browse.$key.tsx
// Grid page behind every Row's "Explore All" link. Pages load as the user
// reaches the bottom of the collection.
// =============================================================

import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft } from "lucide-react";
import { MediaCard } from "@/components/MediaCard";
import { ErrorMessage } from "@/components/Skeletons";
import type { MediaItem } from "@/lib/api";
import { resolveCollection } from "@/lib/collections";
import { useCardStyle } from "@/lib/cardStyle";

export const Route = createFileRoute("/browse/$key")({
  ssr: false,
  component: Browse,
  head: () => ({
    meta: [
      { title: "Browse Collection — WatchWave" },
      {
        name: "description",
        content: "Explore a full collection of movies, TV shows and anime on WatchWave.",
      },
      { property: "og:title", content: "Browse Collection — WatchWave" },
      {
        property: "og:description",
        content: "Explore a full collection of movies, TV shows and anime on WatchWave.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});

function Browse() {
  const { key } = Route.useParams();
  // resolveCollection builds a fresh object for genre keys, so memoize on the
  // key — a new identity each render would re-run the reset effect below and
  // restart fetching forever.
  const collection = useMemo(() => resolveCollection(key), [key]);
  const { cardStyle } = useCardStyle();
  const [items, setItems] = useState<MediaItem[]>([]);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [hasMore, setHasMore] = useState(Boolean(collection));
  const sentinelRef = useRef<HTMLDivElement>(null);
  const loadingRef = useRef(false);
  const pageRef = useRef(0);
  const collectionRef = useRef(collection);
  const itemsRef = useRef<MediaItem[]>([]);

  const loadPage = useCallback(async (nextPage: number, replace = false) => {
    const activeCollection = collectionRef.current;
    if (!activeCollection || loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    setError(null);
    try {
      const nextItems = await activeCollection.fetchPage(nextPage);
      const previous = replace ? [] : itemsRef.current;
      const seen = new Set<string>();
      const merged = [...previous, ...nextItems].filter((item) => {
        const id = `${item.type}-${item.id}`;
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      });
      // A page that adds nothing new (the source repeating itself or clamping
      // its last page) must END pagination — otherwise the sentinel keeps
      // firing on every render and the grid flickers without ever finishing.
      const grew = merged.length > previous.length;
      itemsRef.current = merged;
      setItems(merged);
      pageRef.current = nextPage;
      setPage(nextPage);
      setHasMore(nextItems.length > 0 && grew);
    } catch (reason) {
      setError(reason);
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    collectionRef.current = collection;
    pageRef.current = 0;
    itemsRef.current = [];
    setItems([]);
    setPage(0);
    setError(null);
    setHasMore(Boolean(collection));
    if (collection) void loadPage(1, true);
  }, [collection, loadPage]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !collection) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && hasMore && !loadingRef.current) {
          void loadPage(pageRef.current + 1);
        }
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [collection, hasMore, loadPage]);

  const title = collection?.title ?? "Collection";

  return (
    <main className="ww-page-enter bg-[var(--nf-bg)] min-h-screen px-[4%] pb-24 pt-24">
      <Link
        to="/"
        className="inline-flex items-center gap-1 text-white/60 hover:text-white transition-colors mb-4 text-sm"
      >
        <ChevronLeft size={16} /> Back
      </Link>

      <h1
        style={{
          fontFamily: "var(--font-display)",
          fontWeight: 700,
          fontSize: "clamp(2rem, 4vw, 3rem)",
          letterSpacing: "0.04em",
          color: "#fff",
        }}
      >
        {title}
      </h1>

      {!collection ? (
        <p className="text-white/60 mt-6">This collection doesn't exist.</p>
      ) : loading && items.length === 0 ? (
        <div
          className={
            cardStyle === "vertical"
              ? "mt-8 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3"
              : "mt-8 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4"
          }
        >
          {Array.from({ length: 20 }).map((_, i) => (
            <div
              key={i}
              className={
                cardStyle === "vertical"
                  ? "aspect-[2/3] rounded-md bg-white/5 animate-pulse"
                  : "aspect-video rounded-md bg-white/5 animate-pulse"
              }
            />
          ))}
        </div>
      ) : error && items.length === 0 ? (
        <div className="mt-8">
          <ErrorMessage
            title="Couldn't load this collection"
            message="Check your connection and try again."
            onRetry={() => void loadPage(1, true)}
          />
        </div>
      ) : (
        <div
          className={
            cardStyle === "vertical"
              ? "mt-8 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-x-3 gap-y-6"
              : "mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-8"
          }
        >
          {items.map((item) => (
            <MediaCard key={`${item.type}-${item.id}`} item={item} fill />
          ))}
          <div
            ref={sentinelRef}
            className="col-span-full flex min-h-16 items-center justify-center"
          >
            {loading && <span className="text-sm text-white/50">Loading more...</span>}
            {!loading && !hasMore && items.length > 0 && (
              <span className="text-sm text-white/40">You reached the end of this collection.</span>
            )}
            {!loading && Boolean(error) && items.length > 0 && (
              <button
                onClick={() => void loadPage(page + 1)}
                className="text-sm text-white/60 hover:text-white"
              >
                Load more
              </button>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
