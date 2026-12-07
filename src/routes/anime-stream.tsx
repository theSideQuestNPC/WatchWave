// =============================================================
// anime-stream.tsx — HiAnime (Consumet) search → details → player
// =============================================================
import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { X, Search as SearchIcon, AlertTriangle, RefreshCcw, EyeOff } from "lucide-react";
import {
  searchAnime,
  getAnimeInfo,
  getEpisodeStream,
  pickMasterSource,
  type HiAnimeSearchItem,
  type HiAnimeInfo,
  type EpisodeStream,
} from "@/lib/animeApi";
import { AnimePlayer } from "@/components/AnimePlayer";
import { api, malEpisodes, type MalEpisode } from "@/lib/api";
import { sanitizeHtml } from "@/lib/sanitize";
import { useSpoilerShieldActive } from "@/lib/experimentalFeatures";
import { isEpisodeSpoilerHidden, revealEpisode } from "@/lib/spoilerShield";

export const Route = createFileRoute("/anime-stream")({
  component: AnimeStreamPage,
  head: () => ({
    meta: [
      { title: "Anime Streaming — HiAnime Player | WatchWave" },
      {
        name: "description",
        content:
          "Search HiAnime, browse episodes and stream anime in an ad-free hls.js player with quality switching and subtitles.",
      },
      { property: "og:title", content: "Anime Streaming — HiAnime Player | WatchWave" },
      {
        property: "og:description",
        content: "Search anime, pick an episode and watch it in WatchWave's ad-free HLS player.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});

function CardSkeleton() {
  return (
    <div className="w-full">
      <div className="aspect-[2/3] w-full rounded-lg skeleton" />
      <div className="mt-2 h-3 w-4/5 rounded-md skeleton" />
      <div className="mt-1.5 h-3 w-2/5 rounded-md skeleton" />
    </div>
  );
}

function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center text-center py-14">
      <div className="mb-3 w-12 h-12 rounded-full bg-destructive/15 text-destructive grid place-items-center">
        <AlertTriangle size={22} />
      </div>
      <p className="text-sm text-muted-foreground max-w-md mb-5">{message}</p>
      {onRetry && (
        <button
          onClick={onRetry}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-semibold"
        >
          <RefreshCcw size={16} /> Try again
        </button>
      )}
    </div>
  );
}

function AnimeStreamPage() {
  const [term, setTerm] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<HiAnimeSearchItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (!query) return;
    let cancelled = false;
    setSearching(true);
    setSearchError("");
    searchAnime(query)
      .then((r) => !cancelled && setResults(r))
      .catch((e: unknown) => {
        if (!cancelled) setSearchError(e instanceof Error ? e.message : "Search failed.");
      })
      .finally(() => !cancelled && setSearching(false));
    return () => {
      cancelled = true;
    };
  }, [query]);

  return (
    <div
      className="min-h-screen"
      style={{ paddingTop: 108, paddingBottom: 80, paddingLeft: "4%", paddingRight: "4%" }}
    >
      <h1 className="text-3xl sm:text-5xl md:text-6xl font-display font-bold text-foreground mb-2">
        Anime Streaming
      </h1>
      <p className="text-sm text-muted-foreground mb-6">
        Search HiAnime, pick an episode and stream it in the ad-free player.
      </p>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(term.trim());
        }}
        className="flex gap-2 max-w-xl mb-8"
      >
        <div className="relative flex-1">
          <SearchIcon
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Search anime (e.g. one piece)"
            className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-card border border-border text-foreground text-sm outline-none focus:border-primary"
          />
        </div>
        <button
          type="submit"
          className="px-5 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-bold"
        >
          Search
        </button>
      </form>

      {searchError && <ErrorBox message={searchError} onRetry={() => setQuery(`${query}`)} />}

      {searching && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-x-4 gap-y-6 sm:gap-x-6 sm:gap-y-8 items-start">
          {Array.from({ length: 10 }).map((_, i) => (
            <CardSkeleton key={i} />
          ))}
        </div>
      )}

      {!searching && !searchError && results.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-x-4 gap-y-6 sm:gap-x-6 sm:gap-y-8 items-start">
          {results.map((a) => (
            <button key={a.id} onClick={() => setSelectedId(a.id)} className="text-left group">
              <div className="aspect-[2/3] w-full rounded-lg overflow-hidden bg-card">
                {a.image ? (
                  <img
                    src={a.image}
                    alt={a.title}
                    loading="lazy"
                    className="w-full h-full object-cover transition group-hover:scale-105"
                  />
                ) : null}
              </div>
              <div className="mt-2 text-sm font-semibold text-foreground line-clamp-2">
                {a.title}
              </div>
              <div className="text-xs text-muted-foreground">
                {[a.type, a.episodes ? `${a.episodes} eps` : null].filter(Boolean).join(" • ")}
              </div>
            </button>
          ))}
        </div>
      )}

      {!searching && !searchError && query && results.length === 0 && (
        <p className="text-sm text-muted-foreground py-14 text-center">
          No anime matched "{query}".
        </p>
      )}

      {selectedId && <DetailsModal animeId={selectedId} onClose={() => setSelectedId(null)} />}
    </div>
  );
}

function DetailsModal({ animeId, onClose }: { animeId: string; onClose: () => void }) {
  const [info, setInfo] = useState<HiAnimeInfo | null>(null);
  const [anilistEpisodes, setAnilistEpisodes] = useState<number | null>(null);
  const [malEpisodeTitles, setMalEpisodeTitles] = useState<MalEpisode[]>([]);
  const [anilistId, setAnilistId] = useState<number | null>(null);
  const [spoilerTick, setSpoilerTick] = useState(0);
  const [infoError, setInfoError] = useState("");
  const [episodeId, setEpisodeId] = useState<string | null>(null);
  const [stream, setStream] = useState<EpisodeStream | null>(null);
  const [streamError, setStreamError] = useState("");
  const [streamLoading, setStreamLoading] = useState(false);
  const [reload, setReload] = useState(0);
  const spoilerShieldActive = useSpoilerShieldActive();
  const spoilerShowId =
    (anilistId ??
      Math.abs(
        Array.from(animeId).reduce(
          (hash, character) => (hash * 31 + character.charCodeAt(0)) | 0,
          0,
        ),
      )) ||
    1;

  useEffect(() => {
    const updateSpoilers = () => setSpoilerTick((value) => value + 1);
    window.addEventListener("ww-spoiler-reveal", updateSpoilers);
    window.addEventListener("pf-storage", updateSpoilers);
    window.addEventListener("pf-title-state", updateSpoilers);
    window.addEventListener("pf-active-profile", updateSpoilers);
    return () => {
      window.removeEventListener("ww-spoiler-reveal", updateSpoilers);
      window.removeEventListener("pf-storage", updateSpoilers);
      window.removeEventListener("pf-title-state", updateSpoilers);
      window.removeEventListener("pf-active-profile", updateSpoilers);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setInfo(null);
    setAnilistEpisodes(null);
    setAnilistId(null);
    setMalEpisodeTitles([]);
    setInfoError("");
    getAnimeInfo(animeId)
      .then((r) => {
        if (cancelled) return;
        setInfo(r);
        void (async () => {
          try {
            const anilistId = await api.findAniListIdByTitle(r.title);
            if (!anilistId || cancelled) return;
            const detail = await api.animeDetail(anilistId);
            if (cancelled || !detail) return;
            setAnilistId(anilistId);
            setAnilistEpisodes(detail.episodes ?? null);
            if (detail.mal_id) {
              const titles = await malEpisodes(detail.mal_id);
              if (!cancelled) setMalEpisodeTitles(titles);
            }
          } catch {
            // HiAnime metadata remains available when enrichment providers fail.
          }
        })();
      })
      .catch(
        (e: unknown) =>
          !cancelled && setInfoError(e instanceof Error ? e.message : "Failed to load details."),
      );
    return () => {
      cancelled = true;
    };
  }, [animeId]);

  useEffect(() => {
    if (!episodeId) return;
    let cancelled = false;
    setStream(null);
    setStreamError("");
    setStreamLoading(true);
    getEpisodeStream(episodeId)
      .then((r) => !cancelled && setStream(r))
      .catch(
        (e: unknown) =>
          !cancelled && setStreamError(e instanceof Error ? e.message : "Stream failed."),
      )
      .finally(() => !cancelled && setStreamLoading(false));
    return () => {
      cancelled = true;
    };
  }, [episodeId, reload]);

  const master = stream ? pickMasterSource(stream) : null;
  const canonicalEpisodeCount = anilistEpisodes ?? info?.episodes.length ?? 0;
  void spoilerTick;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 overflow-y-auto p-4 pt-[calc(1rem+var(--safe-top,0px))] sm:p-8 sm:pt-[calc(2rem+var(--safe-top,0px))]">
      <div className="mx-auto max-w-4xl rounded-2xl bg-card border border-border p-4 sm:p-6 relative">
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 w-9 h-9 grid place-items-center rounded-full bg-background/80 text-foreground"
        >
          <X size={18} />
        </button>

        {infoError && <ErrorBox message={infoError} />}

        {!info && !infoError && (
          <div className="flex gap-5">
            <div className="w-32 sm:w-40 aspect-[2/3] rounded-lg skeleton shrink-0" />
            <div className="flex-1 space-y-3 pt-2">
              <div className="h-5 w-2/3 rounded-md skeleton" />
              <div className="h-3 w-full rounded-md skeleton" />
              <div className="h-3 w-5/6 rounded-md skeleton" />
              <div className="h-3 w-4/6 rounded-md skeleton" />
            </div>
          </div>
        )}

        {info && (
          <>
            {episodeId && (
              <div className="mb-6">
                {streamLoading && <div className="w-full aspect-video rounded-xl skeleton" />}
                {streamError && !streamLoading && (
                  <ErrorBox message={streamError} onRetry={() => setReload((r) => r + 1)} />
                )}
                {master && !streamLoading && (
                  <AnimePlayer
                    src={master.url}
                    subtitles={stream?.subtitles}
                    poster={info.image}
                    onRetry={() => setReload((r) => r + 1)}
                  />
                )}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-5">
              {info.image && (
                <img
                  src={info.image}
                  alt={info.title}
                  className="w-32 sm:w-40 aspect-[2/3] object-cover rounded-lg shrink-0"
                />
              )}
              <div className="min-w-0">
                <h2 className="text-xl sm:text-2xl md:text-3xl font-display font-bold text-foreground pr-12">
                  {info.title}
                </h2>
                <div className="text-xs text-muted-foreground mt-1">
                  {[
                    info.type,
                    info.status,
                    canonicalEpisodeCount ? `${canonicalEpisodeCount} episodes` : null,
                  ]
                    .filter(Boolean)
                    .join(" • ")}
                </div>
                {info.description && (
                  <p
                    className="text-sm text-muted-foreground mt-3 line-clamp-6"
                    dangerouslySetInnerHTML={{ __html: sanitizeHtml(info.description) }}
                  />
                )}
              </div>
            </div>

            <h3 className="mt-7 mb-3 text-sm font-bold tracking-wide text-foreground">Episodes</h3>
            {info.episodes.length === 0 ? (
              <p className="text-sm text-muted-foreground">No episodes listed for this title.</p>
            ) : (
              <div className="grid grid-cols-5 sm:grid-cols-8 md:grid-cols-10 gap-2">
                {info.episodes.map((ep, index) => {
                  const episodeNumber = index + 1;
                  const malTitle = malEpisodeTitles.find(
                    (entry) => entry.mal_id === episodeNumber,
                  )?.title;
                  const title = malTitle || ep.title || `Episode ${episodeNumber}`;
                  const hidden = isEpisodeSpoilerHidden(
                    "anime",
                    spoilerShowId,
                    0,
                    episodeNumber,
                    spoilerShieldActive,
                  );
                  return (
                    <div key={ep.id} className="flex flex-col items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setEpisodeId(ep.id)}
                        title={hidden ? `Episode ${episodeNumber}` : title}
                        aria-label={
                          hidden
                            ? `Play episode ${episodeNumber}`
                            : `Play episode ${episodeNumber}: ${title}`
                        }
                        className={`grid h-10 w-full place-items-center rounded-md border text-sm font-semibold ${
                          episodeId === ep.id
                            ? "border-transparent bg-primary text-primary-foreground"
                            : "border-border text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {hidden ? (
                          <span className="flex items-center gap-1">
                            {episodeNumber}
                            <EyeOff size={12} aria-hidden="true" />
                          </span>
                        ) : (
                          episodeNumber
                        )}
                      </button>
                      {hidden && (
                        <button
                          type="button"
                          aria-label={`Reveal episode ${episodeNumber}`}
                          onClick={() => revealEpisode("anime", spoilerShowId, 0, episodeNumber)}
                          className="rounded-md bg-[#2d2d2d] px-2 py-1 text-[13px] font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                        >
                          Reveal
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
