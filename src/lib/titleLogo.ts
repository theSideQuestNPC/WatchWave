/** A TMDB image entry (only the fields we score on). */
export type TitleLogoImage = {
  file_path: string;
  width?: number;
  height?: number;
  iso_639_1?: string | null;
  vote_average?: number;
  vote_count?: number;
};

const IMG = "https://image.tmdb.org/t/p/w500";
/** Below this width/height ratio a "logo" is really box art with the title
 *  baked in, which renders as an opaque sticker on a card. */
const WORDMARK_ASPECT = 2.2;
/** Between these ratios the artwork is a real logo, just not a long one —
 *  stacked/blockbuster wordmarks (Toy Story, Frozen, Up, most Pixar/Disney
 *  titles). Far better than no logo at all, and object-contain renders them
 *  cleanly. Below MIN_ASPECT it's effectively square box art. */
const BLOCKBUSTER_ASPECT = 1.2;

function bestOf(pool: TitleLogoImage[]): TitleLogoImage | undefined {
  if (pool.length === 0) return undefined;
  const voted = pool.filter((l) => (l.vote_count ?? 0) > 0);
  const score = (l: TitleLogoImage) =>
    voted.length > 0
      ? (l.vote_average ?? 0) * (1 + Math.min(l.vote_count ?? 0, 10) / 10)
      : (l.width as number) / (l.height as number);
  return pool.reduce((b, l) => (score(l) > score(b) ? l : b));
}

/**
 * Pick the wordmark to show for a title.
 *
 * Width alone is the wrong signal. A renamed film keeps its retired artwork on
 * TMDB, and the old art can be the widest of the set — *Avengers: Doomsday*
 * still holds its "Kang Dynasty" logo at aspect 2.74, wider than every current
 * one — so a "widest variant wins" rule shows the wrong title.
 *
 * Community votes track the logo actually in use, so: narrow to en/null
 * entries, drop the boxy title-treatment tiles, then take the best vote score
 * (rating weighted by how many people voted). If nothing has votes, fall back
 * to the widest remaining variant.
 *
 * When NO variant clears the wordmark bar, blockbusters are the exception:
 * their official logos are stacked (Toy Story, Frozen) and were being skipped
 * entirely, leaving plain-text titles everywhere. Accept a slightly taller
 * logo before giving up.
 */
export function pickTitleLogoUrl(logos: TitleLogoImage[] | undefined | null): string | undefined {
  const all = logos ?? [];
  if (all.length === 0) return undefined;

  const en = all.filter((l) => ["en", null].includes(l.iso_639_1 ?? null));
  const shaped = (en.length > 0 ? en : all).filter(
    (l) => typeof l.width === "number" && typeof l.height === "number" && l.height > 0,
  );
  if (shaped.length === 0) return undefined;

  const wordmarks = shaped.filter(
    (l) => (l.width as number) / (l.height as number) >= WORDMARK_ASPECT,
  );
  const best =
    bestOf(wordmarks) ??
    bestOf(shaped.filter((l) => (l.width as number) / (l.height as number) >= BLOCKBUSTER_ASPECT));
  if (!best) return undefined;
  return `${IMG}${best.file_path}`;
}
