// =============================================================
// TechTags.tsx — the technical tags of a release, as small logo chips.
//
// Each tag is its own chip, styled like the TV / ANIME badges on the card
// hover (white container, black content), holding a vector lockup instead of
// loose text: the Dolby double-D for Vision/Atmos, a globe for streaming
// sources, a disc for BluRay, an IC for codecs, a level meter for audio, a
// gauge for bitrate, the HDR badge for HDR. Inline only — no assets, no
// network, no borders.
// =============================================================

type GlyphKind = "dolby" | "globe" | "disc" | "chip" | "waves" | "gauge" | "film" | "none";

/** 14×14 viewBox glyphs drawn in the current text colour. */
function Glyph({ kind, className }: { kind: GlyphKind; className?: string }) {
  const stroke = {
    viewBox: "0 0 14 14",
    "aria-hidden": true,
    className,
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2.4,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };

  switch (kind) {
    case "dolby":
      // The double-D mark.
      return (
        <svg viewBox="0 0 26 14" aria-hidden="true" className={className} fill="currentColor">
          <path d="M0 0h4.6C10 0 13.4 3.1 13.4 7s-3.4 7-8.8 7H0V0Zm2.1 2v10h2.5c3.2 0 5.3-2 5.3-5s-2.1-5-5.3-5H2.1Z" />
          <path d="M26 0h-4.6C16 0 12.6 3.1 12.6 7s3.4 7 8.8 7H26V0Zm-2.1 2v10h-2.5c-3.2 0-5.3-2-5.3-5s2.1-5 5.3-5h2.5Z" />
        </svg>
      );
    case "globe":
      return (
        <svg {...stroke}>
          <circle cx="7" cy="7" r="5.4" />
          <ellipse cx="7" cy="7" rx="2.3" ry="5.4" />
          <path d="M1.6 7h10.8" />
        </svg>
      );
    case "disc":
      return (
        <svg {...stroke}>
          <circle cx="7" cy="7" r="5.4" />
          <circle cx="7" cy="7" r="1.4" fill="currentColor" stroke="none" />
        </svg>
      );
    case "chip":
      return (
        <svg {...stroke}>
          <rect x="3.4" y="3.4" width="7.2" height="7.2" rx="1.2" />
          <path d="M5.2 1v2.4M8.8 1v2.4M5.2 10.6V13M8.8 10.6V13M1 5.2h2.4M1 8.8h2.4M10.6 5.2H13M10.6 8.8H13" />
        </svg>
      );
    case "waves":
      return (
        <svg viewBox="0 0 14 14" aria-hidden="true" className={className} fill="currentColor">
          <rect x="0.2" y="4.6" width="2.2" height="4.8" rx="1" />
          <rect x="3" y="2.4" width="2.2" height="9.2" rx="1" />
          <rect x="5.8" y="0.8" width="2.2" height="12.4" rx="1" />
          <rect x="8.6" y="3.2" width="2.2" height="7.6" rx="1" />
          <rect x="11.4" y="5" width="2.2" height="4" rx="1" />
        </svg>
      );
    case "gauge":
      return (
        <svg {...stroke}>
          <path d="M1.4 10.4a5.6 5.6 0 0 1 11.2 0" />
          <path d="M7 10.4 9.9 6.5" />
        </svg>
      );
    case "film":
      return (
        <svg {...stroke}>
          <rect x="1" y="2.6" width="12" height="8.8" rx="1.2" />
          <path d="M1 5.6h12M1 8.4h12M4.2 2.6v8.8M9.8 2.6v8.8" />
        </svg>
      );
    default:
      return null;
  }
}

type Logo = { kind: GlyphKind; label: string; wide?: boolean };

/** Which mark a tag gets. Brand marks first, then the kind of the tag. */
function logoFor(tag: string): Logo {
  if (tag.startsWith("Dolby Vision")) return { kind: "dolby", label: "Vision", wide: true };
  if (tag.startsWith("Atmos")) return { kind: "dolby", label: tag, wide: true };
  if (/^hdr/i.test(tag) || tag === "HLG") return { kind: "none", label: tag };
  if (/web-dl|webrip|hdtv|predvd/i.test(tag)) return { kind: "globe", label: tag };
  if (/bluray|dvdrip|hdrip|remux|cam/i.test(tag)) return { kind: "disc", label: tag };
  if (/hevc|h\.264|av1|vp9/i.test(tag)) return { kind: "chip", label: tag };
  if (/atmos|ddp|ac3|aac|dts|truehd|flac|opus/i.test(tag)) return { kind: "waves", label: tag };
  if (/mbps/i.test(tag)) return { kind: "gauge", label: tag };
  if (/bit/i.test(tag)) return { kind: "film", label: tag };
  return { kind: "none", label: tag };
}

function TechTag({ tag }: { tag: string }) {
  const { kind, label, wide } = logoFor(tag);

  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded-[2px] bg-white px-[7px] py-[4px] text-black"
      title={tag}
      aria-label={tag}
    >
      <Glyph kind={kind} className={wide ? "h-[10px] w-[18px]" : "h-[12px] w-[12px]"} />
      <span className="text-[0.62rem] font-black uppercase leading-none tracking-tight">
        {label}
      </span>
    </span>
  );
}

export function TechTags({ tags, className }: { tags: string[]; className?: string }) {
  if (tags.length === 0) return null;
  return (
    <span className={`flex min-w-0 flex-wrap items-center gap-1.5 ${className ?? ""}`}>
      {tags.map((tag) => (
        <TechTag key={tag} tag={tag} />
      ))}
    </span>
  );
}
