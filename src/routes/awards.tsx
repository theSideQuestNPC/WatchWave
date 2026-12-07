import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@/lib/dataFetch";
import { MediaCard } from "@/components/MediaCard";
import { ErrorMessage, RowSkeleton } from "@/components/Skeletons";
import { useCardStyle } from "@/lib/cardStyle";
import { AWARD_CATEGORIES, fetchAwardWinners } from "@/lib/awards";

export const Route = createFileRoute("/awards")({
  validateSearch: (search: Record<string, unknown>) => ({
    award: typeof search.award === "string" ? search.award : "",
  }),
  component: AwardsPage,
  head: () => ({ meta: [{ title: "Browse by Awards — WatchWave" },
      { name: "description", content: "Discover award-winning movies and series on WatchWave." },
      { property: "og:title", content: "Browse by Awards — WatchWave" },
      { property: "og:description", content: "Discover award-winning movies and series on WatchWave." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ] }),
});

function AwardsPage() {
  const { award: awardId } = Route.useSearch();
  const award = AWARD_CATEGORIES.find((entry) => entry.id === awardId);
  const { cardStyle } = useCardStyle();
  const results = useQuery({
    queryKey: ["award-winners", awardId],
    queryFn: () => fetchAwardWinners(awardId),
    enabled: Boolean(award),
    staleTime: 30 * 60 * 1000,
  });
  const gridClass =
    cardStyle === "vertical"
      ? "grid grid-cols-2 xs:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3 md:gap-4"
      : "grid grid-cols-1 xs:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4 md:gap-5";

  if (!award) {
    return (
      <main className="min-h-screen bg-[var(--nf-bg)] px-[4%] pb-20 pt-24 text-white">
        <h1 className="font-display text-4xl font-bold md:text-5xl">Browse by Awards</h1>
        <p className="mt-3 text-white">Choose an award from the home or categories page.</p>
        <Link
          to="/categories"
          search={{ create: false }}
          className="mt-5 inline-block text-sm text-white underline"
        >
          Browse categories
        </Link>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[var(--nf-bg)] px-[4%] pb-20 pt-24 text-white">
      <Link
        to="/categories"
        search={{ create: false }}
        className="text-sm text-white/60 transition-colors hover:text-white"
      >
        ← Categories
      </Link>
      <h1 className="mt-3 font-display text-4xl font-bold md:text-5xl">{award.name}</h1>
      <p className="mt-2 text-sm text-white/55">Award-winning titles</p>

      {results.isLoading ? (
        <div className="-mx-[4%] mt-5">
          <RowSkeleton title={`${award.name} winners`} count={8} />
        </div>
      ) : results.isError ? (
        <div className="mt-6">
          <ErrorMessage
            title={`Couldn't load ${award.name} winners`}
            message={results.error instanceof Error ? results.error.message : "Please try again."}
            onRetry={() => results.refetch()}
          />
        </div>
      ) : results.data ? (
        <>
          {results.data.failedCount > 0 && (
            <p role="status" className="mt-4 text-sm text-amber-200/80">
              {results.data.failedCount} title
              {results.data.failedCount === 1 ? " could" : "s could"} not be loaded.
            </p>
          )}
          {results.data.items.length > 0 ? (
            <div className={`mt-6 ${gridClass}`}>
              {results.data.items.map((item) => (
                <MediaCard key={`${item.type}-${item.id}`} item={item} fill />
              ))}
            </div>
          ) : (
            <p className="mt-8 font-medium text-white">No titles are listed for this award yet.</p>
          )}
        </>
      ) : (
        <RowSkeleton title={`${award.name} winners`} count={8} />
      )}
    </main>
  );
}
