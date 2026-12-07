// =============================================================
// releaseTags.ts — the technical tags a release file name carries.
//
// The same names that state audio languages also state HDR, the video codec,
// the audio format and often a bitrate, e.g.
//   "Movie.2024.2160p.NF.WEB-DL.DV.HDR10.x265.DDP5.1.Atmos.Hindi-English.mkv"
// This reads those into short, display-ready chips so the download list can
// say "Dolby Vision · WEB-DL · HEVC · DDP 5.1" without the user decoding the
// file name. Nothing is inferred: a tag only appears when the name says it.
// =============================================================

export type ReleaseTags = {
  /** "Dolby Vision", "HDR10+", "HDR10", "HLG" */
  hdr?: string;
  /** "HEVC", "H.264", "AV1", "VP9" */
  video?: string;
  /** "DDP 5.1", "DTS-HD 7.1", "Atmos 5.1", "AAC 2.0" */
  audio?: string;
  /** "18.4 Mbps" / "640 kbps" */
  bitrate?: string;
  /** "10-bit" */
  bitDepth?: string;
  /** "WEB-DL", "BluRay", "HDRip", … */
  source?: string;
};

/** Chip order: picture quality first, then the file itself, then sound. */
export function formatReleaseTags(tags: ReleaseTags): string[] {
  return [tags.hdr, tags.bitDepth, tags.source, tags.video, tags.audio, tags.bitrate].filter(
    (tag): tag is string => typeof tag === "string" && tag.length > 0,
  );
}

function bitrateOf(text: string): string | undefined {
  const match = /(\d+(?:\.\d+)?)\s*(kbps|kb\/s|mbps|mb\/s)/.exec(text);
  if (!match) return undefined;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return undefined;
  const perSecond = match[2].startsWith("m") ? value : value / 1000;
  // A "1 kbps" tag is noise; keep only plausible video/audio rates.
  if (perSecond < 0.05 || perSecond > 200) return undefined;
  return `${Number(perSecond.toFixed(1))} Mbps`;
}

function channelsOf(text: string): string | undefined {
  // The separator is required, or "1080p" would read as a "1.0" layout.
  const match = /(?:^|[^0-9])([1257])[._\s-]([01])(?:[^0-9]|$)/.exec(text);
  if (!match) return undefined;
  return `${match[1]}.${match[2]}`;
}

// Audio tags are glued to their channel count ("DDP5.1", "AAC2.0"), and digits
// count as word characters, so a trailing \b would never match them.
function audioOf(text: string): string | undefined {
  if (/\batmos(?![a-z])/.test(text)) return "Atmos";
  if (/\btruehd(?![a-z])/.test(text)) return "TrueHD";
  if (/\bdts[.\s-]?x(?![a-z])/.test(text)) return "DTS:X";
  if (/\bdts[.\s-]?hd(?![a-z])/.test(text)) return "DTS-HD";
  if (/\bdts(?![a-z])/.test(text)) return "DTS";
  if (/\b(eac3|ddp|dd\+|e-?ac-?3)(?![a-z])/.test(text)) return "DDP";
  if (/\b(ac3|dolby\s*digital)(?![a-z])/.test(text)) return "AC3";
  if (/\baac(?![a-z])/.test(text)) return "AAC";
  if (/\bflac(?![a-z])/.test(text)) return "FLAC";
  if (/\bopus(?![a-z])/.test(text)) return "Opus";
  return undefined;
}

function hdrOf(text: string): string | undefined {
  if (/dolby[.\s-]?vision|\bdovi\b|\bdv\b/.test(text)) return "Dolby Vision";
  if (/hdr10[.\s-]?\+|hdr10plus/.test(text)) return "HDR10+";
  if (/\bhdr10\b/.test(text)) return "HDR10";
  if (/\bhdr\b/.test(text)) return "HDR";
  if (/\bhlg\b/.test(text)) return "HLG";
  return undefined;
}

function videoOf(text: string): string | undefined {
  if (/\b(x265|h[.\s-]?265|hevc)\b/.test(text)) return "HEVC";
  if (/\b(x264|h[.\s-]?264|avc)\b/.test(text)) return "H.264";
  if (/\bav1\b/.test(text)) return "AV1";
  if (/\bvp9\b/.test(text)) return "VP9";
  return undefined;
}

function sourceOf(text: string): string | undefined {
  if (/\bremux\b/.test(text)) return "Remux";
  if (/\bweb[.\s-]?dl\b/.test(text)) return "WEB-DL";
  if (/\bweb[.\s-]?rip\b/.test(text)) return "WEBRip";
  if (/\b(bdrip|brrip|bluray|blu[.\s-]ray)\b/.test(text)) return "BluRay";
  if (/\bhdrip\b/.test(text)) return "HDRip";
  if (/\bdvdrip\b/.test(text)) return "DVDRip";
  if (/\bhdtv\b/.test(text)) return "HDTV";
  if (/\b(predvd|pre[.\s-]dvd)\b/.test(text)) return "PreDVD";
  if (/\b(hdcam|camrip|hqcam)\b/.test(text)) return "CAM";
  return undefined;
}

/**
 * Read the technical tags out of any of the strings a source gives us (file
 * name, release label, quality). Missing tags stay `undefined`.
 */
export function parseReleaseTags(...sources: Array<string | undefined | null>): ReleaseTags {
  const raw = sources
    .filter((source): source is string => typeof source === "string" && source.length > 0)
    .join(" ")
    .toLowerCase();
  if (!raw) return {};

  // Dots and underscores separate tokens in file names but are not spaces for
  // things like "dd5.1"; the regexes above accept both separators.
  const text = raw.replace(/[()[\]{}]/g, " ");

  // Channels only mean anything next to an audio format; without one, a number
  // like "2.1" in a size ("2.1 GB") would be read as a speaker layout.
  const audio = audioOf(text);
  const channels = audio ? channelsOf(text) : undefined;
  const tags: ReleaseTags = {
    hdr: hdrOf(text),
    video: videoOf(text),
    audio: audio ? `${audio}${channels ? ` ${channels}` : ""}` : undefined,
    bitrate: bitrateOf(text),
    source: sourceOf(text),
  };

  if (/\b(10[.\s-]?bit)\b/.test(text)) tags.bitDepth = "10-bit";

  return tags;
}
