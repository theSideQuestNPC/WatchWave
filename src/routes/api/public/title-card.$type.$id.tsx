import { ImageResponse } from "@/lib/og/index.edge.js";
import { createFileRoute } from "@tanstack/react-router";
import { DEFAULT_SHARE_IMAGE } from "@/lib/seo";
import { fetchTmdbAnimePreview, fetchTmdbPreview, type Preview } from "@/lib/socialPreview.server";

const WATCHWAVE_LOGO = "https://watchwave.pro/assets/wlogonobg.png";

async function inlineImage(url: string | undefined): Promise<string | null> {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const allowed =
      parsed.protocol === "https:" &&
      (parsed.hostname === "image.tmdb.org" || parsed.hostname === "watchwave.pro");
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
        fontFamily: "sans-serif",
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
            "linear-gradient(90deg, rgba(4,4,8,0.97) 0%, rgba(4,4,8,0.82) 48%, rgba(4,4,8,0.24) 100%)",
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
      <img
        src={watchwaveLogo}
        width={220}
        height={112}
        style={{
          position: "absolute",
          top: 38,
          left: 54,
          objectFit: "contain",
          objectPosition: "left top",
        }}
      />
      <div
        style={{
          position: "absolute",
          top: 54,
          right: 58,
          display: "flex",
          fontSize: 22,
          color: "rgba(255,255,255,0.78)",
        }}
      >
        watchwave.pro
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
              fontWeight: 700,
              letterSpacing: "-1.5px",
            }}
          >
            {name}
          </div>
        )}
        <div
          style={{
            display: "flex",
            padding: "13px 20px",
            borderRadius: 12,
            background: "rgba(8,8,12,0.76)",
            border: "1px solid rgba(255,255,255,0.24)",
            fontSize: 25,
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
          return Response.redirect(DEFAULT_SHARE_IMAGE, 302);
        }
        try {
          const preview = await loadPreview(params.type, id, new URL(request.url).searchParams);
          if (!preview) return Response.redirect(DEFAULT_SHARE_IMAGE, 302);
          const [backdrop, watchwaveLogo, titleLogo] = await Promise.all([
            inlineImage(preview.image),
            inlineImage(WATCHWAVE_LOGO),
            inlineImage(preview.titleLogo),
          ]);
          if (!backdrop || !watchwaveLogo) return Response.redirect(DEFAULT_SHARE_IMAGE, 302);
          const card = titleCard(
            { ...preview, image: backdrop, titleLogo: titleLogo ?? "" },
            watchwaveLogo,
          );
          const response = new ImageResponse(card, { width: 1200, height: 630 });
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
          return Response.redirect(DEFAULT_SHARE_IMAGE, 302);
        }
      },
    },
  },
});
