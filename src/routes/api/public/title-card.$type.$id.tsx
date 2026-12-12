import { ImageResponse } from "@/lib/og/index.edge.js";
import { createFileRoute } from "@tanstack/react-router";
import {
  fetchTmdbAnimePreview,
  fetchTmdbPreview,
  titleArtworkFallback,
  type Preview,
} from "@/lib/socialPreview.server";

const ASSET_ORIGIN = import.meta.env.DEV ? "http://localhost:8080" : "https://watchwave.pro";
const WATCHWAVE_LOGO = `${ASSET_ORIGIN}/assets/wlogonobg.png`;

async function inlineImage(url: string | undefined): Promise<string | null> {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const allowed =
      (parsed.protocol === "https:" &&
        (parsed.hostname === "image.tmdb.org" || parsed.hostname === "watchwave.pro")) ||
      (import.meta.env.DEV && parsed.origin === ASSET_ORIGIN);
    if (!allowed) return null;
    const response = await fetch(parsed, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) return null;
    const type = response.headers.get("content-type")?.split(";")[0];
    if (!type || !/^image\/(?:jpeg|png|webp)$/.test(type)) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > 5_000_000) return null;
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 8192) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
    }
    return `data:${type};base64,${btoa(binary)}`;
  } catch {
    return null;
  }
}

function loadPreview(
  type: string,
  id: number,
  searchParams: URLSearchParams,
): Promise<Preview | null> {
  if (type === "movie" || type === "tv") return fetchTmdbPreview(type, id);
  if (type !== "anime") return Promise.resolve(null);
  const title = searchParams.get("title")?.trim().slice(0, 160);
  const year = searchParams.get("year")?.trim();
  if (!title) return Promise.resolve(null);
  return fetchTmdbAnimePreview(title, year && /^\d{4}$/.test(year) ? year : undefined);
}

function titleCard(preview: Preview, watchwaveLogo: string) {
  const name = preview.name ?? preview.title.replace(/ — WatchWave$/, "");
  const type =
    preview.mediaType === "movie" ? "Movie" : preview.mediaType === "tv" ? "TV Show" : "Anime";
  const details = [
    type,
    preview.year,
    preview.rating ? `${preview.rating.toFixed(1)}/10` : undefined,
    ...(preview.genres ?? []).slice(0, 3),
  ].filter(Boolean);

  return (
    <div
      style={{
        width: "1200px",
        height: "630px",
        display: "flex",
        position: "relative",
        overflow: "hidden",
        background: "#08080b",
        color: "white",
        fontFamily: "Inter",
      }}
    >
      <img
        src={preview.image}
        width={1200}
        height={630}
        style={{ position: "absolute", inset: 0, objectFit: "cover" }}
      />
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          background:
            "linear-gradient(90deg, rgba(4,4,8,0.65) 0%, rgba(4,4,8,0.25) 48%, rgba(4,4,8,0.02) 100%)",
        }}
      />
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          background: "linear-gradient(0deg, rgba(4,4,8,0.94) 0%, transparent 62%)",
        }}
      />
      <div
        style={{
          display: "flex",
          position: "absolute",
          top: 38,
          left: 54,
          width: 300,
          height: 67,
          overflow: "hidden",
        }}
      >
        <img
          src={watchwaveLogo}
          width={347}
          height={181}
          style={{ position: "absolute", left: -23, top: -58 }}
        />
      </div>
      <div
        style={{
          position: "absolute",
          left: 60,
          right: 60,
          bottom: 52,
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
        }}
      >
        {preview.titleLogo ? (
          <img
            src={preview.titleLogo}
            width={590}
            height={190}
            style={{ objectFit: "contain", objectPosition: "left bottom", marginBottom: 28 }}
          />
        ) : (
          <div
            style={{
              display: "flex",
              maxWidth: 930,
              marginBottom: 28,
              fontSize: name.length > 42 ? 52 : 68,
              lineHeight: 1.06,
              fontWeight: 600,
              letterSpacing: "-1.5px",
            }}
          >
            {name}
          </div>
        )}
        <div
          style={{
            display: "flex",
            fontSize: 24,
            color: "#010203",
            fontWeight: 600,
            letterSpacing: "0.2px",
          }}
        >
          {details.join("  ·  ")}
        </div>
      </div>
    </div>
  );
}

export const Route = createFileRoute("/api/public/title-card/$type/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const id = Number(params.id);
        if (!Number.isSafeInteger(id) || id <= 0) {
          return new Response("Invalid title", { status: 404 });
        }
        let preview: Preview | null = null;
        try {
          preview = await loadPreview(params.type, id, new URL(request.url).searchParams);
          if (!preview) return titleArtworkFallback(preview);
          const [backdrop, watchwaveLogo, titleLogo, fontResponse] = await Promise.all([
            inlineImage(preview.image),
            inlineImage(WATCHWAVE_LOGO),
            inlineImage(preview.titleLogo),
            fetch(`${ASSET_ORIGIN}/fonts/inter-social.ttf`, {
              signal: AbortSignal.timeout(5000),
            }),
          ]);
          if (!backdrop || !watchwaveLogo || !fontResponse.ok) {
            return titleArtworkFallback(preview);
          }
          const card = titleCard(
            { ...preview, image: backdrop, titleLogo: titleLogo ?? "" },
            watchwaveLogo,
          );
          const response = new ImageResponse(card, {
            width: 1200,
            height: 630,
            adaptiveDetails: true,
            fonts: [
              {
                name: "Inter",
                data: await fontResponse.arrayBuffer(),
                weight: 600,
                style: "normal",
              },
            ],
          });
          const body = await response.arrayBuffer();
          return new Response(body, {
            headers: {
              "content-type": "image/png",
              "cache-control": "public, max-age=86400, s-maxage=604800",
              "x-content-type-options": "nosniff",
            },
          });
        } catch (error) {
          console.warn("[title-card] Couldn't generate title artwork", error);
          return titleArtworkFallback(preview);
        }
      },
    },
  },
});
