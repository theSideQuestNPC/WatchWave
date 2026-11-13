import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Loader2, X, AlertTriangle, ExternalLink, Magnet, FileDown } from "lucide-react";
import { vidVaultUrl, zeroTwoMoviesUrl, api } from "@/lib/api";

function MarqueeText({
  text,
  className,
  title,
}: {
  text: string;
  className?: string;
  title?: string;
}) {
  const wrapRef = useRef<HTMLSpanElement>(null);
  const innerRef = useRef<HTMLSpanElement>(null);
  const [overflowPx, setOverflowPx] = useState(0);

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const inner = innerRef.current;
    if (!wrap || !inner) return;

    const measure = () => {
      setOverflowPx(Math.max(0, inner.scrollWidth - wrap.clientWidth));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(wrap);
    ro.observe(inner);
    return () => ro.disconnect();
  }, [text]);

  // Slow scroll (~28px/s), but starts the moment you hover (no lead-in pause).
  const duration = Math.max(6, overflowPx / 28);
  const innerStyle: CSSProperties | undefined =
    overflowPx > 0
      ? ({
          ["--marquee-overflow"]: `${overflowPx}px`,
          ["--marquee-duration"]: `${duration}s`,
        } as CSSProperties)
      : undefined;

  return (
    <span ref={wrapRef} className={`block overflow-hidden whitespace-nowrap ${className ?? ""}`}>
      <span
        ref={innerRef}
        className={overflowPx > 0 ? "torrent-marquee-inner" : "inline-block whitespace-nowrap"}
        style={innerStyle}
        title={title ?? text}
      >
        {text}
      </span>
    </span>
  );
}

export type DownloadModalProps = {
  open: boolean;
  onClose: () => void;
  mediaType: "movie" | "tv" | "anime";
  tmdbId?: number | string;
  animeId?: number | string;
  imdbId?: string;
  title: string;
  season?: number;
  episode?: number;
  sourceUrl: string;
};

function pad(n: number) {
  return String(n).padStart(2, "0");
}

export function DownloadModal({
  open,
  onClose,
  mediaType,
  tmdbId,
  animeId,
  imdbId,
  title,
  season,
  episode,
  sourceUrl,
}: DownloadModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formattedTitle, setFormattedTitle] = useState("");
  const [redirectUrl, setRedirectUrl] = useState<string>("");
  const [torrents, setTorrents] = useState<import("@/lib/torrentio").TorrentioParsed[]>([]);
  const [torrentLoading, setTorrentLoading] = useState(false);

  // Group and limit torrents by quality (TV 8 / anime 10 / movies 5), sorted by seeders
  const groupedTorrents = useMemo(() => {
    const perQuality =
      mediaType === "anime" ? 10 : mediaType === "tv" ? 8 : 5;
    const groups: Record<string, import("@/lib/torrentio").TorrentioParsed[]> = {};

    torrents.forEach((t) => {
      const quality = t.quality.toLowerCase();
      if (!groups[quality]) groups[quality] = [];
      groups[quality].push(t);
    });

    Object.keys(groups).forEach((quality) => {
      groups[quality].sort((a, b) => {
        const aSeeders = parseInt(a.seeders || "0");
        const bSeeders = parseInt(b.seeders || "0");
        return bSeeders - aSeeders;
      });
      groups[quality] = groups[quality].slice(0, perQuality);
    });

    // Sort quality groups: 4k > 1080p > 720p > 480p > others
    const qualityOrder = ["4k", "2160p", "1080p", "720p", "660p", "576p", "480p", "360p", "sd"];
    const sortedQualities = Object.keys(groups).sort((a, b) => {
      const aIdx = qualityOrder.indexOf(a);
      const bIdx = qualityOrder.indexOf(b);
      if (aIdx !== -1 && bIdx !== -1) return aIdx - bIdx;
      if (aIdx !== -1) return -1;
      if (bIdx !== -1) return 1;
      return a.localeCompare(b);
    });

    return sortedQualities.map((quality) => ({
      quality,
      torrents: groups[quality],
    }));
  }, [torrents, mediaType]);

  const isEpisodic = mediaType !== "movie";

  const headerLabel = useMemo(() => {
    if (formattedTitle) return formattedTitle;
    if (isEpisodic && episode != null) {
      return season != null
        ? `${title} - S${pad(season)}E${pad(episode)}`
        : `${title} - E${pad(episode)}`;
    }
    return title;
  }, [formattedTitle, isEpisodic, title, season, episode]);

  // Guaranteed clean fallback link
  const fallbackUrl = useMemo(() => {
    const clean = (title || "").trim();
    if (!clean) return "https://videodownloader.site/";
    const searchQuery = encodeURIComponent(clean).replace(/%20/g, "+");
    return `https://videodownloader.site/?q=${searchQuery}`;
  }, [title]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    setLoading(true);
    setError(null);
    setFormattedTitle("");
    setRedirectUrl(fallbackUrl);

    const params = new URLSearchParams({
      url: sourceUrl || "",
      type: mediaType,
      title: title || "",
    });
    const id = mediaType === "anime" ? (animeId ?? tmdbId) : tmdbId;
    if (id != null) params.set(mediaType === "anime" ? "animeId" : "tmdbId", String(id));
    if (season != null) params.set("season", String(season));
    if (episode != null) params.set("episode", String(episode));

    (async () => {
      try {
        const res = await fetch(`/api/fetch-download-sources?${params.toString()}`);
        const data = await res.json().catch(() => null);
        if (cancelled) return;

        if (data && data.status === "success") {
          setFormattedTitle(data.mediaInfo?.formattedTitle || "");
          if (data.redirectUrl) {
            setRedirectUrl(data.redirectUrl);
          }
        }
      } catch {
        // Fallback URL is already set
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, sourceUrl, mediaType, tmdbId, animeId, title, season, episode, fallbackUrl]);

  // Torrentio scrape — fetched from our server so it isn't blocked by this
  // page's host CSP. Our server resolves the IMDB id (and a TMDB→IMDB mapping
  // for anime) and returns the sorted magnets / torrent links.
  const ttIdRef = useRef<string | null>(null);
  const ttIdKeyRef = useRef<string>("");
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const identity = `${mediaType}:${title}:${imdbId ?? ""}`;
    if (ttIdKeyRef.current !== identity) {
      ttIdKeyRef.current = identity;
      ttIdRef.current = null;
    }
    const requestTorrentio = async (streamId: string) => {
      setTorrentLoading(true);
      try {
        const params = new URLSearchParams([
          ["q", streamId],
          ["type", mediaType === "anime" ? "anime" : mediaType === "tv" ? "tv" : "movie"],
        ]);
        if (season != null) params.set("season", String(season));
        if (episode != null) params.set("episode", String(episode));

        const r = await fetch(`/api/torrentio?${params.toString()}`);
        const data = (await r.json().catch(() => ({}))) as { torrents?: import("@/lib/torrentio").TorrentioParsed[] };
        if (!cancelled) setTorrents(data.torrents ?? []);
      } catch {
        if (!cancelled) setTorrents([]);
      } finally {
        if (!cancelled) setTorrentLoading(false);
      }
    };

    const cached = imdbId || ttIdRef.current;
    const cachedOk =
      cached &&
      (mediaType === "anime" ? cached.startsWith("kitsu:") || /^tt\d+$/.test(cached) : /^tt\d+$/.test(cached));
    if (cachedOk && cached) {
      requestTorrentio(cached);
      return () => {
        cancelled = true;
      };
    }

    (async () => {
      try {
        if (mediaType === "anime") {
          const kitsuId = await api.findKitsuId(title);
          if (cancelled) return;
          if (kitsuId) {
            ttIdRef.current = `kitsu:${kitsuId}`;
            await requestTorrentio(`kitsu:${kitsuId}`);
            return;
          }
          const imdb = await api.findImdbIdForAnime(title);
          if (cancelled || !imdb) return;
          ttIdRef.current = imdb;
          await requestTorrentio(imdb);
          return;
        }
        const resolved = imdbId || (await api.findImdbId(title));
        if (cancelled || !resolved) return;
        ttIdRef.current = resolved;
        await requestTorrentio(resolved);
      } catch {
        /* leave ref null */
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, imdbId, title, mediaType, season, episode]);

  const target = redirectUrl || fallbackUrl;

  // VidVault link
  const vidVaultHref = useMemo(() => {
    if (mediaType === "anime") {
      const id = imdbId ?? tmdbId ?? animeId;
      if (id == null) return "";
      return vidVaultUrl("tv", id, { season, episode });
    }
    if (!tmdbId) return "";
    return vidVaultUrl(mediaType, tmdbId, { season, episode });
  }, [mediaType, imdbId, tmdbId, animeId, season, episode]);

  // 02Movies link
  const zeroTwoMoviesHref = useMemo(() => {
    const id = tmdbId ?? animeId;
    if (id == null) return "";
    return zeroTwoMoviesUrl(mediaType, id, { season, episode });
  }, [mediaType, tmdbId, animeId, season, episode]);

  const handleRedirect = () => {
    if (loading) return;
  };

  if (!open || !mounted || typeof document === "undefined" || !document.body) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] grid place-items-center bg-black/80 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Download options"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-neutral-900 rounded-2xl border border-neutral-800 shadow-2xl overflow-hidden flex flex-col"
        style={{ maxHeight: '85vh' }}
      >
        <div className="flex items-start gap-3 p-5 border-b border-neutral-800">
          <div className="min-w-0 flex-1">
            <p className="text-[11px]  tracking-widest text-neutral-500 font-medium">Download</p>
            <h2 className="group text-lg font-semibold text-white mt-0.5">
              <MarqueeText text={headerLabel} />
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="text-neutral-400 hover:text-white transition shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        <div className="p-5 space-y-4 flex-shrink-0">
          {loading && (
            <div className="flex items-center gap-3 text-neutral-400 text-sm py-4 justify-center">
              <Loader2 size={18} className="animate-spin" />
              Preparing link…
            </div>
          )}

          {!loading && error && (
            <div className="flex items-start gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4 text-center space-y-2">
            <p className="text-sm font-normal text-neutral-200">
              External download links for <strong className="text-white">"{title}"</strong>
            </p>
            <p className="text-xs text-amber-300/80 leading-snug">
              Use ad broker while trying to download for a better experience.
            </p>
          </div>
        </div>

        <div className="p-5 pt-0 space-y-3 overflow-y-auto" style={{ maxHeight: 'calc(85vh - 180px)' }}>
          {/* ── Loading state ── */}
          {loading ? (
            <div className="flex items-center justify-center gap-2 bg-neutral-700 text-neutral-400 font-bold rounded-xl py-3 cursor-not-allowed">
              <Loader2 size={18} className="animate-spin" /> Preparing link…
            </div>
          ) : (
            <>
              {/* ── 1: VidVault ── */}
              {vidVaultHref && (
                <a
                  href={vidVaultHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleRedirect}
                  className="flex w-full items-center justify-center gap-2 bg-[#E50914] text-white font-medium rounded-xl py-3 hover:bg-[#E50914]/85 transition text-center no-underline"
                >
                  <ExternalLink size={16} /> VidVault
                </a>
              )}

              {/* ── 2: OmniSave ── */}
              <a
                href={target}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleRedirect}
                className="flex w-full items-center justify-center gap-2 bg-[#E50914] text-white font-medium rounded-xl py-3 hover:bg-[#E50914]/85 transition text-center cursor-pointer no-underline"
              >
                <ExternalLink size={16} /> OmniSave
              </a>

              {/* ── 3: 02Movies ── */}
              {zeroTwoMoviesHref && (
                <a
                  href={zeroTwoMoviesHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleRedirect}
                  className="flex w-full items-center justify-center gap-2 bg-[#E50914] text-white font-medium rounded-xl py-3 hover:bg-[#E50914]/85 transition text-center no-underline"
                >
                  <ExternalLink size={16} /> 02Movies
                </a>
              )}

              {/* ── 4: Torrents ── */}
              {torrentLoading ? (
                <div className="rounded-xl border border-neutral-800 bg-neutral-950 py-6 px-4 flex flex-col items-center gap-2">
                  <Loader2 size={20} className="animate-spin text-[#E50914]" />
                  <p className="text-xs font-semibold text-white">Loading Torrents…</p>
                </div>
              ) : groupedTorrents.length > 0 ? (
                <div className="rounded-xl border border-neutral-800 bg-neutral-950 overflow-hidden">
                  <p className="px-4 pt-3 pb-2 text-[11px] tracking-widest text-neutral-500 font-medium">
                    Torrents — Best Peers
                  </p>
                  {groupedTorrents.map((group) => (
                    <div key={group.quality} className="border-b border-neutral-800/60 last:border-b-0">
                      <div className="px-4 py-2 bg-neutral-900/50">
                        <span className="text-xs font-bold text-white uppercase">
                          {group.quality} ({group.torrents.length})
                        </span>
                      </div>
                      <div className="divide-y divide-neutral-800/40">
                        {group.torrents.map((t, i) => {
                          const href = t.magnet ?? t.torrentLink ?? "#";
                          const isMagnet = !!t.magnet;
                          return (
                            <a
                              key={`${i}-${t.magnet || t.torrentLink || ""}`}
                              href={href}
                              target={isMagnet ? undefined : "_blank"}
                              rel="noopener noreferrer"
                              onClick={handleRedirect}
                              onContextMenu={(e) => e.preventDefault()}
                              className="group flex items-center gap-3 px-4 py-2.5 hover:bg-neutral-800/60 transition no-underline"
                            >
                              <span className="shrink-0 grid place-items-center w-9 h-9 rounded-md bg-[#E50914]/15 text-[#E50914] font-black text-[10px] leading-none">
                                {t.quality}
                              </span>
                              <span className="min-w-0 flex-1 overflow-hidden">
                                <MarqueeText
                                  className="text-xs font-semibold text-white mb-0.5"
                                  text={t.title || `${t.quality}`}
                                  title={t.rawTitle || t.title}
                                />
                                <MarqueeText
                                  className="text-[11px] text-neutral-400"
                                  text={[
                                    t.size ? `${t.size}` : null,
                                    t.seeders ? `${t.seeders} seeders` : null,
                                    t.source ? `${t.source}` : null,
                                    isMagnet ? "Magnet" : ".Torrent",
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                />
                              </span>
                              {isMagnet ? (
                                <Magnet size={16} className="shrink-0 text-neutral-300" />
                              ) : (
                                <FileDown size={16} className="shrink-0 text-neutral-300" />
                              )}
                            </a>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </>
          )}

          {!loading && (
            <p className="text-[11px] text-center text-neutral-500 break-all">
              External link: {target}
            </p>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
