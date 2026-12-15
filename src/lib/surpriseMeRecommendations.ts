import { api, TMDB_GENRE_NAMES, type MediaItem, type SurpriseMeDiscoverOptions } from "@/lib/api";
import { getMatchPercentile } from "@/lib/recommendationEngine";
import { getAllTitleStates } from "@/lib/titleState";

export type SurpriseMediaChoice = "movie" | "tv" | "anime" | "any";
export type EpisodeRange = "1-6" | "7-12" | "13-24" | "25-50" | "51-100" | "100+";
export type RatingChoice = "6+" | "7+" | "8+" | "7-8" | "8.5+";
export type ReleaseChoice = "2025+" | "2020s" | "2010s" | "2000s" | "classics";
export type AudienceChoice = "solo" | "partner" | "friends" | "family";

export interface SurprisePreferences {
  type: SurpriseMediaChoice | null;
  genres: string[];
  moods: string[];
  audience: AudienceChoice | null;
  episodes: EpisodeRange | null;
  rating: RatingChoice | null;
  release: ReleaseChoice | null;
  avoids: string[];
}

export const SURPRISE_GENRES = [
  "Action",
  "Adventure",
  "Animation",
  "Comedy",
  "Crime",
  "Documentary",
  "Drama",
  "Family",
  "Fantasy",
  "History",
  "Horror",
  "Kids",
  "Reality",
  "Soap",
  "Talk Show",
  "TV Movie",
  "War & Politics",
  "Martial Arts",
  "Heist",
  "Spy",
  "Disaster",
  "Biography",
  "Coming of Age",
  "Survival",
  "Time Travel",
  "Dystopian",
  "Paranormal",
  "Mythology",
  "Stand-Up Comedy",
  "Music",
  "Mystery",
  "Romance",
  "Sci-Fi",
  "Sports",
  "Superhero",
  "Thriller",
  "War",
  "Western",
] as const;

export const SURPRISE_MOODS = [
  "Fun",
  "Laugh out loud",
  "Feel-good",
  "Cozy",
  "Family night",
  "Night with friends",
  "Date night",
  "Relaxing",
  "Hyped",
  "Edge of seat",
  "Intense",
  "Dark",
  "Mind-bending",
  "Emotional",
  "Nostalgic",
  "Inspiring",
] as const;

export const SURPRISE_AUDIENCES = [
  { value: "solo", label: "Solo" },
  { value: "partner", label: "Partner" },
  { value: "friends", label: "Friends" },
  { value: "family", label: "Family with kids" },
] as const;

export const EPISODE_RANGES: { value: EpisodeRange; label: string }[] = [
  { value: "1-6", label: "Mini-series (1–6)" },
  { value: "7-12", label: "7–12" },
  { value: "13-24", label: "13–24" },
  { value: "25-50", label: "25–50" },
  { value: "51-100", label: "51–100" },
  { value: "100+", label: "100+" },
];

export const RATING_CHOICES: { value: RatingChoice; label: string }[] = [
  { value: "6+", label: "6 and up" },
  { value: "7+", label: "7 and up" },
  { value: "8+", label: "8 and up" },
  { value: "7-8", label: "Hidden gems (7–8)" },
  { value: "8.5+", label: "Acclaimed (8.5+)" },
];

export const RELEASE_CHOICES: { value: ReleaseChoice; label: string }[] = [
  { value: "2025+", label: "New (2025+)" },
  { value: "2020s", label: "2020s" },
  { value: "2010s", label: "2010s" },
  { value: "2000s", label: "2000s" },
  { value: "classics", label: "Classics" },
];

export const SURPRISE_AVOIDS = [
  "Horror",
  "Gore",
  "Sad endings",
  "Heavy romance",
  "Slow pace",
  "Subtitles",
  "Cliffhangers",
  "Violence",
  "Reality TV",
  "Musicals",
  "Long runtime",
] as const;

const MOVIE_GENRES: Record<string, number> = {
  Action: 28,
  Adventure: 12,
  Animation: 16,
  Comedy: 35,
  Crime: 80,
  Documentary: 99,
  Drama: 18,
  Family: 10751,
  Fantasy: 14,
  History: 36,
  Horror: 27,
  Kids: 10751,
  "TV Movie": 10770,
  "War & Politics": 10752,
  Music: 10402,
  Mystery: 9648,
  Romance: 10749,
  "Sci-Fi": 878,
  Thriller: 53,
  War: 10752,
  Western: 37,
};

const TV_GENRES: Record<string, number> = {
  Action: 10759,
  Adventure: 10759,
  Animation: 16,
  Comedy: 35,
  Crime: 80,
  Documentary: 99,
  Drama: 18,
  Family: 10762,
  Fantasy: 10765,
  History: 10768,
  Horror: 27,
  Kids: 10762,
  Reality: 10764,
  Soap: 10766,
  "Talk Show": 10767,
  "War & Politics": 10768,
  Mystery: 9648,
  Romance: 10749,
  "Sci-Fi": 10765,
  Thriller: 53,
  War: 10768,
};

const MOOD_DETAILS: Record<string, { genres: string[]; keywords: string[] }> = {
  Fun: { genres: ["Comedy", "Adventure"], keywords: ["funny", "adventure"] },
  "Laugh out loud": {
    genres: ["Comedy"],
    keywords: ["slapstick comedy", "buddy comedy"],
  },
  "Feel-good": { genres: ["Comedy", "Family"], keywords: ["feel good", "uplifting"] },
  Cozy: { genres: ["Comedy", "Family"], keywords: ["comfort", "slice of life"] },
  "Family night": { genres: ["Family", "Animation", "Adventure"], keywords: ["family"] },
  "Night with friends": {
    genres: ["Action", "Comedy"],
    keywords: ["friendship", "party"],
  },
  "Date night": { genres: ["Romance", "Comedy"], keywords: ["romantic comedy", "romance"] },
  Relaxing: { genres: ["Animation", "Family"], keywords: ["slice of life", "feel good"] },
  Hyped: { genres: ["Action", "Adventure"], keywords: ["superhero", "heist"] },
  "Edge of seat": { genres: ["Thriller", "Mystery"], keywords: ["suspense", "survival"] },
  Intense: { genres: ["Action", "Thriller"], keywords: ["survival", "revenge"] },
  Dark: { genres: ["Thriller", "Mystery"], keywords: ["dark", "psychological thriller"] },
  "Mind-bending": {
    genres: ["Sci-Fi", "Mystery"],
    keywords: ["mind-bending", "time travel"],
  },
  Emotional: { genres: ["Drama", "Romance"], keywords: ["coming of age", "emotional"] },
  Nostalgic: { genres: ["Family", "Adventure"], keywords: ["nostalgia", "coming of age"] },
  Inspiring: { genres: ["Drama", "History"], keywords: ["inspirational", "underdog"] },
};

const AUDIENCE_GENRES: Record<AudienceChoice, string[]> = {
  solo: [],
  partner: ["Romance", "Comedy"],
  friends: ["Action", "Comedy"],
  family: ["Family", "Animation", "Adventure"],
};

const AVOID_GENRES: Record<string, { movie: number[]; tv: number[] }> = {
  Horror: { movie: [27], tv: [27] },
  "Heavy romance": { movie: [10749], tv: [10749] },
  "Reality TV": { movie: [], tv: [10764] },
};

const AVOID_KEYWORDS: Record<string, string[]> = {
  Gore: ["gore", "graphic violence"],
  "Sad endings": ["tragic ending", "sad ending"],
  "Slow pace": ["slow burn", "slow-paced"],
  Cliffhangers: ["cliffhanger"],
  Violence: ["violence", "graphic violence"],
  Musicals: ["musical"],
};

const SPECIAL_GENRE_KEYWORDS: Record<string, string[]> = {
  Biography: ["biography"],
  "Coming of Age": ["coming of age"],
  Disaster: ["disaster"],
  Dystopian: ["dystopia"],
  Heist: ["heist"],
  "Martial Arts": ["martial arts"],
  Mythology: ["mythology"],
  Paranormal: ["paranormal"],
  Spy: ["spy"],
  "Stand-Up Comedy": ["stand-up comedy"],
  Survival: ["survival"],
  "Time Travel": ["time travel"],
  Music: ["music"],
  Sports: ["sports"],
  Superhero: ["superhero"],
  Western: ["western"],
};

const MAX_PAGES = 5;

export function titleKey(item: Pick<MediaItem, "type" | "id">): string {
  return `${item.type}:${item.id}`;
}

export function matchesEpisodeRange(count: number, range: EpisodeRange): boolean {
  switch (range) {
    case "1-6":
      return count >= 1 && count <= 6;
    case "7-12":
      return count >= 7 && count <= 12;
    case "13-24":
      return count >= 13 && count <= 24;
    case "25-50":
      return count >= 25 && count <= 50;
    case "51-100":
      return count >= 51 && count <= 100;
    case "100+":
      return count >= 100;
  }
}

function genreIdsFor(labels: string[], type: "movie" | "tv"): number[] {
  const map = type === "movie" ? MOVIE_GENRES : TV_GENRES;
  return [...new Set(labels.flatMap((label) => (map[label] ? [map[label]] : [])))];
}

function releaseDates(
  release: ReleaseChoice | null,
): Pick<SurpriseMeDiscoverOptions, "releaseFrom" | "releaseTo"> {
  switch (release) {
    case "2025+":
      return { releaseFrom: "2025-01-01" };
    case "2020s":
      return { releaseFrom: "2020-01-01", releaseTo: "2029-12-31" };
    case "2010s":
      return { releaseFrom: "2010-01-01", releaseTo: "2019-12-31" };
    case "2000s":
      return { releaseFrom: "2000-01-01", releaseTo: "2009-12-31" };
    case "classics":
      return { releaseTo: "1999-12-31" };
    default:
      return {};
  }
}

function ratingBounds(
  rating: RatingChoice | null,
): Pick<SurpriseMeDiscoverOptions, "ratingMin" | "ratingMax"> {
  switch (rating) {
    case "6+":
      return { ratingMin: 6 };
    case "7+":
      return { ratingMin: 7 };
    case "8+":
      return { ratingMin: 8 };
    case "7-8":
      return { ratingMin: 7, ratingMax: 8 };
    case "8.5+":
      return { ratingMin: 8.5 };
    default:
      return {};
  }
}

function yearInRange(item: MediaItem, release: ReleaseChoice | null): boolean {
  if (!release) return true;
  const year = Number(item.year);
  if (!Number.isFinite(year)) return false;
  switch (release) {
    case "2025+":
      return year >= 2025;
    case "2020s":
      return year >= 2020 && year <= 2029;
    case "2010s":
      return year >= 2010 && year <= 2019;
    case "2000s":
      return year >= 2000 && year <= 2009;
    case "classics":
      return year < 2000;
  }
}

function hasAvoidedGenre(item: MediaItem, avoids: string[]): boolean {
  const avoidedIds = avoids.flatMap((avoid) => {
    const mapped = AVOID_GENRES[avoid];
    return mapped ? (item.type === "movie" ? mapped.movie : mapped.tv) : [];
  });
  return (item.genre_ids ?? []).some((id) => avoidedIds.includes(id));
}

function certificationIsFamilyFriendly(certification?: string): boolean {
  if (!certification) return true;
  const normalized = certification.trim().toUpperCase();
  return !["R", "NC-17", "TV-MA", "TV-14"].includes(normalized);
}

function labelsForItem(item: MediaItem): Set<string> {
  const labels = new Set(
    (item.genre_ids ?? [])
      .map((id) => TMDB_GENRE_NAMES[id])
      .filter((name): name is string => !!name),
  );
  if (item.genre_ids?.includes(10759)) labels.add("Adventure");
  if (item.genre_ids?.includes(10765)) labels.add("Fantasy");
  if (item.genre_ids?.includes(10762)) labels.add("Family");
  if (item.genre_ids?.includes(10751) || item.genre_ids?.includes(10762)) labels.add("Kids");
  if (item.genre_ids?.includes(10768)) labels.add("History");
  if (item.genre_ids?.includes(10768)) labels.add("War & Politics");
  if (item.genre_ids?.includes(10767)) labels.add("Talk Show");
  return labels;
}

function selectedGenreMatches(item: MediaItem, selectedGenres: string[]): boolean {
  const type = item.type === "movie" ? "movie" : "tv";
  const map = type === "movie" ? MOVIE_GENRES : TV_GENRES;
  const ids = genreIdsFor(selectedGenres, type);
  if (ids.length > 0 && !(item.genre_ids ?? []).some((id) => ids.includes(id))) return false;
  return selectedGenres.every(
    (genre) =>
      !!map[genre] ||
      !!SPECIAL_GENRE_KEYWORDS[genre] ||
      (!MOVIE_GENRES[genre] && !TV_GENRES[genre]),
  );
}

export function scoreSurprisePick(
  item: MediaItem,
  preferences: SurprisePreferences,
  matchScore = getMatchPercentile(item),
): number {
  const moodGenres = preferences.moods.flatMap((mood) => MOOD_DETAILS[mood]?.genres ?? []);
  const audienceGenres = preferences.audience ? AUDIENCE_GENRES[preferences.audience] : [];
  const selected = [...new Set([...preferences.genres, ...moodGenres, ...audienceGenres])];
  const labels = labelsForItem(item);
  const coverage =
    selected.length === 0
      ? 0
      : selected.filter((genre) => labels.has(genre)).length / selected.length;
  const ratingSignal = Math.max(0, Math.min(10, item.rating ?? 0));
  const ratingPreferencePenalty =
    preferences.rating === "6+" && (item.rating ?? 0) < 6
      ? 18
      : preferences.rating === "7+" && (item.rating ?? 0) < 7
        ? 18
        : preferences.rating === "8+" && (item.rating ?? 0) < 8
          ? 18
          : preferences.rating === "7-8" && (item.rating ?? 0) < 7
            ? 18
            : preferences.rating === "7-8" && (item.rating ?? 0) > 8
              ? 8
              : preferences.rating === "8.5+" && (item.rating ?? 0) < 8.5
                ? 18
                : 0;
  const releasePreferencePenalty = yearInRange(item, preferences.release) ? 0 : 16;
  const episodePreferencePenalty = preferences.episodes
    ? typeof item.episodes === "number"
      ? matchesEpisodeRange(item.episodes, preferences.episodes)
        ? 0
        : 20
      : 10
    : 0;
  const avoidPreferencePenalty =
    (hasAvoidedGenre(item, preferences.avoids) ? 30 : 0) +
    (preferences.avoids.includes("Subtitles") && item.originalLanguage !== "en" ? 15 : 0);
  return (
    matchScore * 0.7 +
    coverage * 25 +
    ratingSignal * 0.5 -
    ratingPreferencePenalty -
    releasePreferencePenalty -
    episodePreferencePenalty -
    avoidPreferencePenalty
  );
}

async function resolveKeywordIds(queries: string[]): Promise<number[]> {
  const unique = [...new Set(queries.map((query) => query.trim()).filter(Boolean))];
  const ids = await Promise.all(unique.map((query) => api.surpriseMeKeywordId(query)));
  return [...new Set(ids.filter((id): id is number => id !== null))];
}

function optionsForEndpoint(
  preferences: SurprisePreferences,
  type: "movie" | "tv",
  keywordIds: number[],
  avoidKeywordIds: number[],
  animeOnly: boolean,
): SurpriseMeDiscoverOptions {
  const moodGenres = preferences.moods.flatMap((mood) => MOOD_DETAILS[mood]?.genres ?? []);
  const audienceGenres = preferences.audience ? AUDIENCE_GENRES[preferences.audience] : [];
  const genres = [...new Set([...preferences.genres, ...moodGenres, ...audienceGenres])];
  const withoutGenreIds = [
    ...new Set(
      preferences.avoids.flatMap((avoid) => {
        const mapped = AVOID_GENRES[avoid];
        return mapped ? (type === "movie" ? mapped.movie : mapped.tv) : [];
      }),
    ),
  ];
  return {
    page: 1,
    animeOnly,
    genreIds: genreIdsFor(genres, type),
    keywordIds,
    withoutGenreIds,
    withoutKeywordIds: avoidKeywordIds,
    ...ratingBounds(preferences.rating),
    ...releaseDates(preferences.release),
    ...(preferences.avoids.includes("Long runtime")
      ? { runtimeMax: type === "movie" ? 150 : 60 }
      : {}),
    familyFriendly: preferences.audience === "family",
  };
}

function optionsWithPage(options: SurpriseMeDiscoverOptions, page: number, keywordIds: number[]) {
  return { ...options, page, keywordIds };
}

export async function getSurpriseRecommendations(
  preferences: SurprisePreferences,
  excludedKeys: ReadonlySet<string>,
): Promise<MediaItem[]> {
  if (!preferences.type) return [];

  const moodDetails = preferences.moods.map((mood) => MOOD_DETAILS[mood]).filter(Boolean);
  const endpointTypes: ("movie" | "tv")[] =
    preferences.type === "anime"
      ? preferences.episodes
        ? ["tv"]
        : ["tv", "movie"]
      : preferences.type === "any"
        ? preferences.episodes
          ? ["tv"]
          : ["movie", "tv"]
        : [preferences.type];
  const genreKeywordQueries = preferences.genres.flatMap((genre) => {
    const configuredKeywords = SPECIAL_GENRE_KEYWORDS[genre];
    if (configuredKeywords) return configuredKeywords;
    const hasNativeGenre = endpointTypes.some(
      (type) => (type === "movie" ? MOVIE_GENRES : TV_GENRES)[genre],
    );
    return hasNativeGenre ? [] : [genre.toLowerCase()];
  });
  const moodKeywordQueries = moodDetails.flatMap((mood) => mood.keywords);
  const avoidKeywordQueries = preferences.avoids.flatMap((avoid) => AVOID_KEYWORDS[avoid] ?? []);
  const [genreKeywordIds, moodKeywordIds, avoidKeywordIds] = await Promise.all([
    resolveKeywordIds(genreKeywordQueries),
    resolveKeywordIds(moodKeywordQueries),
    resolveKeywordIds(avoidKeywordQueries),
  ]);
  const withKeywordIds = [...new Set([...genreKeywordIds, ...moodKeywordIds])];
  const keywordPasses =
    moodKeywordIds.length > 0 ? [withKeywordIds, genreKeywordIds] : [withKeywordIds];
  const baseOptions = endpointTypes.map((type) => ({
    type,
    options: optionsForEndpoint(
      preferences,
      type,
      withKeywordIds,
      avoidKeywordIds,
      preferences.type === "anime",
    ),
  }));
  const watchedKeys = new Set(
    getAllTitleStates()
      .filter((state) => state.watchStatus === "watched")
      .map((state) => `${state.type}:${state.id}`),
  );
  const candidates = new Map<string, MediaItem>();

  for (const keywordIds of keywordPasses) {
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const batches = await Promise.all(
        baseOptions.map(({ type, options }) =>
          api.surpriseMeDiscover(type, optionsWithPage(options, page, keywordIds)),
        ),
      );
      const pageItems = batches
        .flat()
        .filter(
          (item) =>
            !excludedKeys.has(titleKey(item)) &&
            !watchedKeys.has(titleKey(item)) &&
            !hasAvoidedGenre(item, preferences.avoids) &&
            selectedGenreMatches(item, preferences.genres) &&
            yearInRange(item, preferences.release) &&
            (preferences.audience !== "family" ||
              certificationIsFamilyFriendly(item.certification)) &&
            (!preferences.avoids.includes("Subtitles") || item.originalLanguage === "en") &&
            (preferences.type !== "anime" || item.isAnime) &&
            (!preferences.episodes || item.type === "tv"),
        )
        .filter((item) => {
          const rating = item.rating;
          if (preferences.rating === "6+") return typeof rating === "number" && rating >= 6;
          if (preferences.rating === "7+") return typeof rating === "number" && rating >= 7;
          if (preferences.rating === "8+") return typeof rating === "number" && rating >= 8;
          if (preferences.rating === "7-8")
            return typeof rating === "number" && rating >= 7 && rating <= 8;
          if (preferences.rating === "8.5+") return typeof rating === "number" && rating >= 8.5;
          return true;
        });
      const withEpisodes = preferences.episodes
        ? await Promise.all(
            pageItems.map(async (item): Promise<MediaItem | null> => {
              const count = await api.surpriseMeEpisodeCount(item.id);
              return count !== null && matchesEpisodeRange(count, preferences.episodes!)
                ? { ...item, episodes: count }
                : null;
            }),
          )
        : pageItems;

      for (const item of withEpisodes) {
        if (item) candidates.set(titleKey(item), item);
      }

      if (candidates.size >= 10) break;
    }
    if (candidates.size >= 10) break;
  }

  if (candidates.size < 10) {
    for (const { type, options } of baseOptions) {
      const relaxedOptions: SurpriseMeDiscoverOptions = {
        ...options,
        genreIds: [],
        keywordIds: [],
        ratingMin: undefined,
        ratingMax: undefined,
        releaseFrom: undefined,
        releaseTo: undefined,
      };
      for (let page = 1; page <= MAX_PAGES && candidates.size < 10; page += 1) {
        const pageItems = (
          await api.surpriseMeDiscover(type, optionsWithPage(relaxedOptions, page, []))
        ).filter(
          (item) =>
            !excludedKeys.has(titleKey(item)) &&
            !watchedKeys.has(titleKey(item)) &&
            !hasAvoidedGenre(item, preferences.avoids) &&
            (preferences.audience !== "family" ||
              certificationIsFamilyFriendly(item.certification)) &&
            (!preferences.avoids.includes("Subtitles") || item.originalLanguage === "en") &&
            (preferences.type !== "anime" || item.isAnime) &&
            (!preferences.episodes || item.type === "tv"),
        );
        const withEpisodes = preferences.episodes
          ? await Promise.all(
              pageItems.map(async (item): Promise<MediaItem> => {
                const count = await api.surpriseMeEpisodeCount(item.id);
                return count === null ? item : { ...item, episodes: count };
              }),
            )
          : pageItems;
        for (const item of withEpisodes) candidates.set(titleKey(item), item);
      }
    }
  }

  if (candidates.size < 10) {
    for (const { type, options } of baseOptions) {
      const broadOptions: SurpriseMeDiscoverOptions = {
        ...options,
        genreIds: [],
        keywordIds: [],
        withoutGenreIds: [],
        withoutKeywordIds: [],
        ratingMin: undefined,
        ratingMax: undefined,
        releaseFrom: undefined,
        releaseTo: undefined,
        runtimeMax: undefined,
      };
      for (let page = 1; page <= MAX_PAGES && candidates.size < 10; page += 1) {
        const pageItems = (
          await api.surpriseMeDiscover(type, optionsWithPage(broadOptions, page, []))
        ).filter(
          (item) =>
            !excludedKeys.has(titleKey(item)) &&
            !watchedKeys.has(titleKey(item)) &&
            (preferences.audience !== "family" ||
              certificationIsFamilyFriendly(item.certification)) &&
            (preferences.type !== "anime" || item.isAnime) &&
            (!preferences.episodes || item.type === "tv"),
        );
        for (const item of pageItems) candidates.set(titleKey(item), item);
      }
    }
  }

  if (candidates.size === 0) return [];
  return [...candidates.values()]
    .sort(
      (a, b) =>
        scoreSurprisePick(b, preferences) - scoreSurprisePick(a, preferences) ||
        (b.popularity ?? 0) - (a.popularity ?? 0),
    )
    .slice(0, 10);
}
