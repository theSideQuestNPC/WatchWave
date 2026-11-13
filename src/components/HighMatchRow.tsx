// =============================================================
// HighMatchRow.tsx — "Top Picks for You"
// A mix of movies, TV shows and anime pulled from the best-of
// catalog lists, filtered strictly to titles the active profile
// matches at 85% or higher. Hides entirely when nothing clears
// the bar (no nearest-match fillers).
// =============================================================

import { useMemo } from "react";
import { useQuery } from "@/lib/dataFetch";
import { api, type MediaItem } from "@/lib/api";
import { Row } from "@/components/Row";
import { RowSkeleton } from "@/components/Skeletons";
import { getMatchPercentile, cacheItemGenres } from "@/lib/recommendationEngine";

export function HighMatchRow() {
  const q = useQuery({
    queryKey: ["high-match-picks"],
    queryFn: async (): Promise<MediaItem[]> => {
      const [movies, tv, anime] = await Promise.all([
        api.topMovies().catch(() => [] as MediaItem[]),
        api.popularTv(1).catch(() => [] as MediaItem[]),
        api.topAnime().catch(() => [] as MediaItem[]),
      ]);
      const pool: MediaItem[] = [...(movies ?? []), ...(tv ?? []), ...(anime ?? [])];
      return pool;
    },
    staleTime: 1000 * 60 * 5,
  });

  const items = useMemo(() => {
    const pool = q.data ?? [];
    if (!pool.length) return pool;

    const scored = pool
      .map((item) => {
        try {
          cacheItemGenres(item);
          const score = getMatchPercentile(item);
          return { item, score };
        } catch {
          return { item, score: 0 };
        }
      })
      .sort((a, b) => b.score - a.score || (b.item.popularity ?? 0) - (a.item.popularity ?? 0));

    const seen = new Set<string>();
    const out: MediaItem[] = [];
    const add = (s: { item: MediaItem }) => {
      const key = `${s.item.type}-${s.item.id}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push(s.item);
    };

    // Strict 85%+ club only — no nearest-match fillers.
    scored.filter((s) => s.score >= 85).forEach(add);
    return out.slice(0, 30);
  }, [q.data]);

  if (q.isLoading) return <RowSkeleton title="Top Picks for You" />;
  if (q.isError || items.length === 0) return null;
  return <Row title="Top Picks for You" items={items} big={true} />;
}
