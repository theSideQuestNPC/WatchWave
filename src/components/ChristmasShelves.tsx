import { api, type MediaItem } from "@/lib/api";
import { Row } from "@/components/Row";
import { useExperimentalFeatures } from "@/lib/experimentalFeatures";
import { filterKids } from "@/lib/kidsMode";
import { getActiveId, getCurrentUserId } from "@/lib/profileDb";

// Share cached keyword pages between festive shelves and catalog pages.
const pages = new Map<string, { at: number; result: Promise<MediaItem[]> }>();
function holidayPage(page: number): Promise<MediaItem[]> {
  const key = `${getCurrentUserId() ?? "local"}:${getActiveId() ?? "none"}:${page}`;
  const cached = pages.get(key);
  if (cached && Date.now() - cached.at < 300_000) return cached.result;
  const result = api
    .byKeyword("movie", 207317, page, { sortBy: "popularity.desc", minVoteCount: 30 })
    .then((items) => items.filter((item) => !!item.poster));
  pages.set(key, { at: Date.now(), result });
  result.catch(() => {
    if (pages.get(key)?.result === result) pages.delete(key);
  });
  if (pages.size > 4) pages.delete(pages.keys().next().value ?? key);
  return result;
}
const festiveFavorites = (page: number) => holidayPage(page).then(filterKids);
const familyChristmas = (page: number) =>
  holidayPage(page)
    .then(filterKids)
    .then((items) =>
      items.filter((item) => item.genre_ids?.includes(10751) || item.genre_ids?.includes(16)),
    );
const christmasComedy = (page: number) =>
  holidayPage(page)
    .then(filterKids)
    .then((items) =>
      items.filter(
        (item) =>
          item.genre_ids?.includes(35) &&
          !item.genre_ids?.includes(10751) &&
          !item.genre_ids?.includes(16),
      ),
    );

export function ChristmasShelves({
  variant,
  shelf,
}: {
  variant: "home" | "catalog";
  /** Render only one festive shelf so Home can spread them between rows. */
  shelf?: "family" | "comedy";
}) {
  const features = useExperimentalFeatures();
  if (!features.enabled || !features.christmasMode) return null;
  return (
    <>
      {variant === "catalog" && (
        <Row
          title="Christmas Movie Night"
          fetchPage={festiveFavorites}
          cacheKey="christmas:movie-night"
          lazy
          big
          limit={20}
          maxPages={3}
        />
      )}
      {shelf !== "comedy" && (
        <Row
          title="Christmas Magic for the Family"
          fetchPage={familyChristmas}
          cacheKey="christmas:family"
          lazy
          big
          limit={20}
          maxPages={3}
        />
      )}
      {shelf !== "family" && (
        <Row
          title="A Very Merry Comedy Night"
          fetchPage={christmasComedy}
          cacheKey="christmas:comedy"
          lazy
          big
          limit={20}
          maxPages={3}
        />
      )}
    </>
  );
}
