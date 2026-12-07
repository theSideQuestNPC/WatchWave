// Live TV & Sports data layer.
//
// Source of truth is the public zlive.st embed feed:
//   /embed/manifest.json -> the full live channel directory
//   /embed/epg.json?full=1 -> all channels and their full daily schedules

import { EPG_PW_CHANNEL_LOGOS } from "@/lib/epgPwChannelLogos";
import { getEpgPwChannelId, EPG_PW_CHANNEL_IDS } from "@/lib/epgPwChannels";
import { isEnglishEpgText } from "@/lib/epgText";
import { TV_LOGO_CHANNEL_LOGOS } from "@/lib/tvLogoChannelLogos";

export type EpgProgramme = {
  title: string;
  desc?: string;
  start: string;
  stop: string;
};

export type LiveCategory =
  | "Sports"
  | "F1"
  | "Kids"
  | "Entertainment"
  | "News"
  | "Documentary"
  | "Other"
  | "Soccer"
  | "Basketball"
  | "Hockey"
  | "Combat"
  | "Baseball"
  | "Football"
  | "Racing"
  | "Tennis"
  | "Cricket";

export type LiveChannel = {
  id: string;
  name: string;
  region?: string;
  flag?: string;
  country?: string;
  quality?: string;
  sport?: string;
  live?: boolean;
  epgId?: string;
  now?: EpgProgramme | null;
  next?: EpgProgramme | null;
  programmes?: EpgProgramme[];
  category: LiveCategory;
  embedUrl?: string;
  /** Direct HLS feed (played in-app via hls.js). */
  streamUrl?: string;
  /** Fallback HLS feeds for the same channel, tried in order. */
  streamUrls?: string[];
  logo?: string;
  matchTimestamp?: number;
  thumbnail?: string;
};

export type LiveGuide = {
  channels: LiveChannel[];
  /** All guide rows in display priority order, including channels with no listing. */
  epgChannels: LiveChannel[];
  generatedAt?: string;
};

export const LIVE_EPG_URL = "/api/public/live-feed?feed=epg";
export const LIVE_MANIFEST_URL = "/api/public/live-feed?feed=manifest";
export const LIVE_EMBED_BASE = "https://zlive.st/embed";
export const EPG_PW_API_BASE = "https://epg.pw/api/epg.json";

export const STREAMFREE_API_BASE = "https://streamfree.top/api/v1";
export const STREAMFREE_EMBED_BASE = "https://streamfree.top/embed";

export const CATEGORY_ORDER: LiveCategory[] = [
  "Sports",
  "Soccer",
  "Basketball",
  "F1",
  "Kids",
  "Entertainment",
  "News",
  "Documentary",
  "Other",
];

export type GuideFilter = "Featured" | "All" | LiveCategory;

export const GUIDE_FILTERS: { key: GuideFilter; label: string }[] = [
  { key: "Featured", label: "Featured" },
  { key: "All", label: "All Channels" },
  { key: "Sports", label: "Sports" },
  { key: "Soccer", label: "Soccer" },
  { key: "Basketball", label: "Basketball" },
  { key: "F1", label: "F1" },
  { key: "Kids", label: "Kids" },
  { key: "Entertainment", label: "Entertainment" },
  { key: "News", label: "News" },
  { key: "Documentary", label: "Documentary" },
  { key: "Other", label: "Other" },
];

// Curated broadcaster logos for the guide channels (iptv-org / broadcaster
// marks). Channels without a mapped logo fall back to a monogram tile, so a
// dead image never leaves a hole in the grid.
const CHANNEL_LOGOS: Record<string, string> = {
  "adult-swim-test":
    "https://upload.wikimedia.org/wikipedia/commons/thumb/e/e4/Adult_Swim_2003_logo.svg/960px-Adult_Swim_2003_logo.svg.png",
  "auto-arena-sport-1-bih": "https://i.imgur.com/RJrJGbW.png",
  "boomerang-uk":
    "https://upload.wikimedia.org/wikipedia/commons/thumb/3/35/Boomerang_2014_logo.svg/960px-Boomerang_2014_logo.svg.png",
  "auto-canal-sport-4-pl": "https://i.imgur.com/BNAPYAx.png",
  "cartoonnetwork-uk":
    "https://upload.wikimedia.org/wikipedia/commons/thumb/8/80/Cartoon_Network_2010_logo.svg/960px-Cartoon_Network_2010_logo.svg.png",
  "auto-cbeebies":
    "https://upload.wikimedia.org/wikipedia/en/thumb/1/16/CBeebies.svg/960px-CBeebies.svg.png",
  "auto-discovery-turbo":
    "https://d2n0069hmnqmmx.cloudfront.net/epgdata/1.0/newchanlogos/512/512/skychb2409.png",
  "auto-hbo-drama":
    "https://upload.wikimedia.org/wikipedia/commons/thumb/5/5c/HBO_Drama_Logo.svg/960px-HBO_Drama_Logo.svg.png",
  "pbs-kids-us":
    "https://upload.wikimedia.org/wikipedia/commons/thumb/e/e3/PBS_Kids_logo_%282022%29.svg/960px-PBS_Kids_logo_%282022%29.svg.png",
  "auto-polsat": "https://i.imgur.com/xff6zGN.png",
  "auto-sky-documentaries": "https://i.imgur.com/bCJZZo6.png",
  "auto-sky-kids":
    "https://d2n0069hmnqmmx.cloudfront.net/epgdata/1.0/newchanlogos/512/512/skychb1147.png",
  "auto-sky-nature":
    "https://d2n0069hmnqmmx.cloudfront.net/epgdata/1.0/newchanlogos/512/512/skychb1194.png",
  "snet-la":
    "https://upload.wikimedia.org/wikipedia/commons/thumb/f/f9/Spectrum_Sportsnet_LA.svg/960px-Spectrum_Sportsnet_LA.svg.png",
  "snet-newyork":
    "https://upload.wikimedia.org/wikipedia/commons/thumb/1/1c/SNY_logo.svg/960px-SNY_logo.svg.png",
  "tntsports-5":
    "https://raw.githubusercontent.com/tv-logo/tv-logos/main/countries/united-kingdom/tnt-sports-5-uk.png",
  "trt-2k":
    "https://upload.wikimedia.org/wikipedia/commons/thumb/8/85/TRT_1_logo_%282021-%29.svg/960px-TRT_1_logo_%282021-%29.svg.png",
  TSN4: "https://i.imgur.com/qJyAWU8.png",
  "auto-tsn1": "https://i.imgur.com/eRFE0jZ.png",
};

const PROVIDED_CHANNEL_LOGOS: Record<string, string> = {
  "auto-cnn": "https://epg.pw/media/images/epg/2025/09/19/20250919172605456493_15.png",
  "cnn-usa": "https://epg.pw/media/images/epg/2025/09/19/20250919172605456493_15.png",
  "auto-espn2": "https://epg.pw/media/images/epg/2025/04/06/20250406040207715406_48.png",
  "auto-sky-news": "https://epg.pw/media/images/epg/2025/01/28/20250128180846147325_94",
  "auto-hbo": "https://epg.pw/media/images/epg/2025/01/28/20250128121822997747_73",
  "auto-nba-tv": "https://epg.pw/media/images/epg/2026/04/26/20260426021640821688_85.png",
};

export function channelLogo(channel: LiveChannel): string | undefined {
  return (
    PROVIDED_CHANNEL_LOGOS[channel.id] ??
    TV_LOGO_CHANNEL_LOGOS[channel.id] ??
    EPG_PW_CHANNEL_LOGOS[channel.id] ??
    CHANNEL_LOGOS[channel.id] ??
    channel.logo
  );
}

export function channelInitials(name: string): string {
  const words = name
    .replace(/[^a-zA-Z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((word) => word && !/^(fhd|hd|uhd|sd|4k|test|backup)$/i.test(word));
  const letters = words.slice(0, 2).map((word) => word[0]?.toUpperCase() ?? "");
  return letters.join("") || "TV";
}

export function shortenChannelName(name: string): string {
  const short = name
    .trim()
    .replace(/\bSports?(?=\s+\d+\b)/gi, "")
    .replace(/\bChannel\b/gi, "") // Remove "Channel"
    .replace(/\bNetwork\b/gi, "") // Remove "Network"
    .replace(/\bTV\b/gi, "") // Remove "TV"
    .replace(/\bLive\b/gi, "") // Remove "Live"
    .replace(/\+?\s*$/gi, "") // Remove trailing + or +
    .replace(/\s+/g, " ") // Collapse multiple spaces
    .trim();

  // If it's too short after removal, keep original
  if (short.length < 2) {
    return name;
  }

  return short;
}

export function shortenProgrammeTitle(title: string): string {
  let short = title.trim();

  // Remove redundant words from programme titles
  short = short
    .replace(/\bSports?\b/gi, "") // Remove "Sport" or "Sports"
    .replace(/\bChannel\b/gi, "") // Remove "Channel"
    .replace(/\bNetwork\b/gi, "") // Remove "Network"
    .replace(/\bTV\b/gi, "") // Remove "TV"
    .replace(/\bLive\b/gi, "") // Remove "Live"
    .replace(/\bEpisode\b/gi, "") // Remove "Episode"
    .replace(/\bSeason\b/gi, "") // Remove "Season"
    .replace(/\bS\d+E\d+\b/gi, "") // Remove S1E1 patterns
    .replace(/\+?\s*$/gi, "") // Remove trailing + or +
    .replace(/\s+/g, " ") // Collapse multiple spaces
    .trim();

  // If it's too short after removal, keep original
  if (short.length < 2) {
    return title;
  }

  return short;
}

export function truncateName(name: string, maxLength: number = 15): string {
  const short = shortenChannelName(name);
  if (short.length <= maxLength) return short;
  return short.slice(0, maxLength) + "...";
}

export function channelEmbedUrl(channelId: string): string {
  return `${LIVE_EMBED_BASE}/${encodeURIComponent(channelId)}`;
}

export function inferCategory(sport: string, name: string): LiveCategory {
  const cleanSport = sport.trim().toLowerCase();
  const cleanName = name.toLowerCase();

  // StreamFree specific categories
  if (cleanSport === "soccer") return "Soccer";
  if (cleanSport === "basketball") return "Basketball";
  if (cleanSport === "hockey") return "Sports";
  if (cleanSport === "combat") return "Sports";
  if (cleanSport === "baseball") return "Sports";
  if (cleanSport === "football") return "Sports";
  if (cleanSport === "racing") return "Sports";
  if (cleanSport === "tennis") return "Sports";
  if (cleanSport === "cricket") return "Sports";

  if (cleanSport === "f1") return "F1";
  if (cleanSport === "kids") return "Kids";
  if (cleanSport === "sports") return /\bf1\b/i.test(name) ? "F1" : "Sports";
  if (cleanSport === "entertainment") return "Entertainment";
  if (/\bf1\b|formula\s?(1|one)\b/i.test(name)) return "F1";
  if (/\bnews\b|headlines?\b/i.test(name)) return "News";
  if (/\bdocumentar|sky nature|discovery|history channel|\bnat geo\b/i.test(name))
    return "Documentary";
  if (/cartoon|boomerang|cbeebies|pbs kids|\bkids\b|disney junior|nickelodeon/i.test(name))
    return "Kids";
  if (
    /\bsport|espn|dazn|be?in\b|\btsn\b|sportsnet|eurosport|\bnfl\b|\bnba\b|\bmlb\b|\bnhl\b|\bufc\b|wwe|soccer|basketball|hockey|combat|baseball|football|racing|tennis|cricket/i.test(
      name,
    )
  )
    return "Sports";
  return cleanSport === "other" ? "Other" : "Entertainment";
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: { accept: "application/json" },
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`Live guide request failed (${response.status})`);
  }
  return (await response.json()) as T;
}

type EpgPayload = {
  generatedAt?: string;
  channels?: Array<{
    id: string;
    name?: string;
    flag?: string;
    epgId?: string;
    country?: string;
    now?: EpgProgramme | null;
    next?: EpgProgramme | null;
    programmes?: EpgProgramme[];
  }>;
};

type ManifestPayload = {
  channels?: Array<{
    id: string;
    name: string;
    region?: string;
    flag?: string;
    quality?: string;
    sport?: string;
    live?: boolean;
  }>;
};

const CHANNEL_PRIORITY_GROUPS: RegExp[] = [
  /^auto-espn$/,
  /^(?:auto-cnn|cnn-usa)$/,
  /^auto-fox-news$/,
  /^auto-bbc-news$/,
  /^auto-hbo$/,
  /^auto-nbc$/,
  /^auto-abc$/,
  /^auto-cbs$/,
  /^auto-fox$/,
  /^auto-sky-sports-premier-league$/,
  /^auto-sky-sports-main-event$/,
  /^auto-sky-sports-football$/,
  /^(?:auto-sky-sports-f1|auto-sky-sport-f1-italia)$/,
  /^(?:auto-bein-sports-mena-[1-9]|bein-arabic-1)$/,
  /^auto-tnt-sports-[1-4]$/,
  /^auto-disney-channel$/,
  /^auto-nickelodeon$/,
  /^(?:auto-cartoon-network|cartoonnetwork-(?:us-east|uk))$/,
  /^auto-espn2$/,
  /^auto-fox-sports-1$/,
  /^auto-nfl-network$/,
  /^auto-nba-tv$/,
  /^auto-sky-news$/,
  /^auto-cnbc$/,
  /^auto-bbc-one-london$/,
  /^auto-bbc-two$/,
  /^(?:auto-dazn-f1|dazn-f1-backup|dazn-f1-test|dazn-f1-test-backup)$/,
  /^(?:auto-dazn-laliga|dazn-laliga-backup)$/,
  /^(?:auto-dazn-1-spain|dazn-1-spain-backup)$/,
  /^(?:auto-dazn-1-germany|dazn-1-germany-backup)$/,
  /^(?:auto-dazn-1-italia|dazn-1-italia-backup|dazn-it-test|dazn-it-backup)$/,
  /^auto-dazn-1-usa$/,
  /^auto-disney-junior$/,
  /^auto-disney-xd$/,
  /^auto-nick-jr$/,
  /^nicktoons-usa$/,
  /^adult-swim-test$/,
  /^(?:auto-boomerang|boomerang-uk)$/,
  /^auto-mtv$/,
  /^auto-comedy-central$/,
  /^auto-fx$/,
  /^auto-amc$/,
  /^auto-usa-network$/,
  /^auto-tbs$/,
  /^auto-tnt$/,
  /^auto-syfy$/,
  /^auto-the-weather-channel$/,
  /^auto-discovery-channel$/,
  /^auto-animal-planet$/,
  /^auto-food-network$/,
  /^auto-hgtv$/,
  /^auto-showtime$/,
  /^auto-starz$/,
  /^auto-univision$/,
  /^auto-telemundo$/,
  /^auto-tudn$/,
  /^auto-fox-sports-2$/,
  /^auto-mlb-network$/,
  /^auto-nhl-network$/,
  /^auto-golf-channel$/,
  /^auto-tennis-channel$/,
  /^auto-sec-network$/,
  /^auto-big-ten-network$/,
  /^auto-acc-network$/,
  /^auto-cbs-sports-network$/,
  /^auto-espnews$/,
  /^auto-espn-deportes$/,
  /^auto-fox-deportes$/,
  /^auto-bein-sports-francais-[1-3]$/,
  /^auto-bein-max-[4-7](?:-francais)?$/,
  /^bein-turkey-[1-2]$/,
  /^bein-qatar-hd$/,
  /^beinsports2-au$/,
  /^skysportsf1-uk2$/,
  /^auto-sky-sports-action$/,
  /^auto-sky-sports-cricket$/,
  /^auto-sky-sports-golf$/,
  /^auto-sky-sports-tennis$/,
  /^auto-sky-sports-racing$/,
  /^auto-sky-sports-mix$/,
  /^auto-sky-sports-news$/,
  /^auto-sky-sports-plus$/,
  /^tntsports-[5-6]$/,
  /^auto-sky-atlantic$/,
  /^auto-sky-one$/,
  /^auto-sky-witness$/,
  /^auto-sky-comedy$/,
  /^auto-sky-crime$/,
  /^auto-sky-documentaries$/,
  /^auto-sky-arts$/,
  /^auto-sky-nature$/,
  /^auto-sky-sci-fi$/,
  /^auto-sky-kids$/,
  /^auto-bbc-america$/,
  /^auto-cbeebies$/,
  /^(?:auto-tsn1|TSN4)$/,
  /^cbc-ca$/,
  /^bnn-canada$/,
  /^(?:auto-sony-sports-network(?:-[3-5])?|sony-sports-[1-5].*)$/,
  /^auto-sky-sport-24$/,
  /^auto-sky-sport-bundesliga$/,
  /^auto-sky-sport-uno$/,
  /^auto-sky-sport-calcio-it$/,
  /^auto-sky-sport-arena-it$/,
  /^auto-sky-sport-max-it$/,
  /^auto-sky-sport-tennis-it$/,
  /^auto-sky-sport-(?:[1-9]-nz|select-nz)$/,
  /^auto-sport-tv[1-5]$/,
  /^auto-movistar-deportes(?:-2)?$/,
  /^auto-movistar-plus$/,
  /^la-1$/,
  /^boing$/,
  /^(?:auto-fox-sports-502-league|fs-502)$/,
  /^auto-fox-sports-501-cricket$/,
  /^auto-fox-sports-50[3-7](?:-footy)?$/,
  /^foxnews$/,
  /^auto-willow-cricket(?:-2)?$/,
  /^(?:auto-super-sport-(?:football|grandstand|premier-league)|spersport-(?:56|grand|premier))$/,
  /^auto-canal-sport(?:-[3-6]-pl|-pl)$/,
  /^auto-canal-extra-[1-2]$/,
  /^auto-polsat$/,
  /^auto-polsat-sport-(?:[1-3]|fight)$/,
  /^auto-eleven-sports-(?:1|2|4)$/,
  /^auto-premier-sports-[1-2]-ie$/,
  /^auto-go3-sport-[1-3]$/,
  /^auto-arena-sport-1-bih$/,
  /^auto-hub-sports-(?:1|3|4|5)-singapore$/,
  /^auto-unite8-sports-1-zee-caf$/,
  /^auto-tyc-sports-internacional$/,
  /^auto-sportdigital-fussball$/,
  /^(?:auto-dazn-2-germany|dazn-2-germany-backup)$/,
  /^(?:auto-dazn-2-spain|dazn-2-spain-backup)$/,
  /^auto-dazn-1-portugal$/,
  /^auto-ufc-fight-pass-24-7$/,
  /^auto-motogp-channel$/,
  /^auto-racer-network$/,
  /^auto-dirtvision-now-24-7$/,
  /^auto-discovery-turbo$/,
  /^auto-discovery-family$/,
  /^auto-premiere$/,
  /^auto-nbc-sports-bay-area$/,
  /^auto-nbc-sports-philadelphia$/,
  /^snet-newyork$/,
  /^snet-la$/,
  /^auto-freeform$/,
  /^auto-fxx$/,
  /^auto-fxm$/,
  /^auto-ae-network$/,
  /^auto-cw$/,
  /^auto-trutv$/,
  /^auto-wapa-america$/,
  /^auto-wapa-deportes$/,
  /^auto-unimas$/,
  /^vh1-usa$/,
  /^WEtv-usa$/,
  /^auto-axs-tv$/,
  /^pbs-kids-us$/,
  /^ytv-ca$/,
  /^treehouse-ca$/,
  /^auto-hbo-comedy$/,
  /^auto-hbo-drama$/,
  /^auto-showtime-(?:2|extreme|family-zone|next|women)$/,
  /^auto-starz-(?:cinema|comedy|kids-and-family)$/,
  /^trt-2k$/,
  /^fox8$/,
];

function sortChannels(channels: LiveChannel[]): LiveChannel[] {
  const getFallbackPriority = (name: string, channel?: LiveChannel): number => {
    const lower = name.toLowerCase();
    if (channel?.embedUrl && channel?.live) {
      return 0;
    }
    if (lower.includes("espn")) return 1;
    if (lower.includes("cnn")) return 2;
    if (lower.includes("sky sports")) return 3;
    if (lower.includes("fox news")) return 4;
    if (lower.includes("bbc")) return 5;
    if (lower.includes("hbo")) return 6;
    if (lower.includes("bein")) return 7;
    if (lower.includes("fox sports")) return 8;
    if (
      lower.includes("nbc") ||
      lower.includes("abc") ||
      lower.includes("cbs") ||
      lower.includes("cw")
    )
      return 9;
    if (lower.includes("tnt")) return 10;
    if (lower.includes("dazn")) return 11;
    if (lower.includes("disney")) return 12;
    if (lower.includes("nickelodeon") || lower.includes("nick")) return 13;
    if (
      lower.includes("cartoon network") ||
      lower.includes("boomerang") ||
      lower.includes("adult swim")
    )
      return 14;
    if (
      lower.includes("nfl network") ||
      lower.includes("nba tv") ||
      lower.includes("nhl network") ||
      lower.includes("mlb network")
    )
      return 15;
    if (
      lower.includes("sky news") ||
      lower.includes("cnbc") ||
      lower.includes("bloomberg") ||
      lower.includes("weather")
    )
      return 16;
    if (
      lower.includes("discovery") ||
      lower.includes("animal planet") ||
      lower.includes("food network") ||
      lower.includes("hgtv")
    )
      return 17;
    if (
      lower.includes("comedy central") ||
      lower.includes("mtv") ||
      lower.includes("vh1") ||
      lower.includes("fx") ||
      lower.includes("amc") ||
      lower.includes("usa") ||
      lower.includes("syfy")
    )
      return 18;
    if (lower.includes("showtime") || lower.includes("starz")) return 19;
    if (
      lower.includes("univision") ||
      lower.includes("telemundo") ||
      lower.includes("tudn") ||
      lower.includes("wapa")
    )
      return 20;
    if (
      lower.includes("sky atlantic") ||
      lower.includes("sky one") ||
      lower.includes("sky comedy") ||
      lower.includes("sky crime") ||
      lower.includes("sky documentary") ||
      lower.includes("sky arts") ||
      lower.includes("sky nature") ||
      lower.includes("sky kids")
    )
      return 21;
    if (lower.includes("tsn") || lower.includes("sony sports") || lower.includes("cbc")) return 22;
    if (
      lower.includes("sec network") ||
      lower.includes("acc network") ||
      lower.includes("big ten") ||
      lower.includes("cbs sports") ||
      lower.includes("golf channel") ||
      lower.includes("tennis channel")
    )
      return 23;
    if (lower.includes("movistar") || lower.includes("la 1") || lower.includes("boing")) return 24;
    if (
      lower.includes("sport tv") ||
      lower.includes("sky sport italia") ||
      lower.includes("sky sport nz") ||
      lower.includes("sky sport bundesliga") ||
      lower.includes("sport24")
    )
      return 25;

    // Tier 3: Niche or regional
    if (
      lower.includes("canal") ||
      lower.includes("polsat") ||
      lower.includes("eleven sports") ||
      lower.includes("go3") ||
      lower.includes("arena") ||
      lower.includes("premier sports") ||
      lower.includes("hub sports")
    )
      return 26;
    if (
      lower.includes("fox sports 50") ||
      lower.includes("willow") ||
      lower.includes("super sport") ||
      lower.includes("unite8")
    )
      return 27;
    if (
      lower.includes("motogp") ||
      lower.includes("ufc") ||
      lower.includes("dirtvision") ||
      lower.includes("racer") ||
      lower.includes("nbc sports") ||
      lower.includes("sportsnet") ||
      lower.includes("tyc") ||
      lower.includes("trt") ||
      lower.includes("pbs kids") ||
      lower.includes("ytv") ||
      lower.includes("treehouse") ||
      lower.includes("cbeebies") ||
      lower.includes("axs") ||
      lower.includes("freeform") ||
      lower.includes("we")
    )
      return 28;
    return 999;
  };

  return [...channels].sort((a, b) => {
    const aRank = CHANNEL_PRIORITY_GROUPS.findIndex((pattern) => pattern.test(a.id));
    const bRank = CHANNEL_PRIORITY_GROUPS.findIndex((pattern) => pattern.test(b.id));
    const aPriority =
      aRank >= 0 ? aRank : CHANNEL_PRIORITY_GROUPS.length + getFallbackPriority(a.name, a);
    const bPriority =
      bRank >= 0 ? bRank : CHANNEL_PRIORITY_GROUPS.length + getFallbackPriority(b.name, b);
    const byPriority = aPriority - bPriority;
    if (byPriority !== 0) return byPriority;

    const byCategory = CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category);
    if (byCategory !== 0) return byCategory;

    return a.name.localeCompare(b.name);
  });
}

/** Merge the channel directory with the guide window into one channel list. */
export function buildLiveGuide(epg: EpgPayload, manifest: ManifestPayload): LiveGuide {
  const epgById = new Map((epg.channels ?? []).map((channel) => [channel.id, channel]));
  const seen = new Set<string>();
  const channels: LiveChannel[] = [];
  const now = Date.now();

  for (const entry of manifest.channels ?? []) {
    if (!entry.id || seen.has(entry.id)) continue;
    if (!entry.name || /\[broken\]/i.test(entry.name)) continue;
    const guide = epgById.get(entry.id);
    const programmes = guide?.programmes?.filter((programme) => isEnglishEpgText(programme.title));
    const currentFromSchedule = programmes?.find(
      (programme) => Date.parse(programme.start) <= now && Date.parse(programme.stop) > now,
    );
    const nextFromSchedule = programmes?.find((programme) => Date.parse(programme.start) > now);
    seen.add(entry.id);
    channels.push({
      id: entry.id,
      name: entry.name.trim(),
      region: entry.region,
      flag: entry.flag || guide?.flag,
      country: guide?.country,
      quality: entry.quality,
      sport: entry.sport,
      live: entry.live !== false,
      epgId: guide?.epgId,
      now:
        guide?.now && isEnglishEpgText(guide.now.title) ? guide.now : (currentFromSchedule ?? null),
      next:
        guide?.next && isEnglishEpgText(guide.next.title) ? guide.next : (nextFromSchedule ?? null),
      programmes,
      category: inferCategory(entry.sport ?? "", entry.name),
    });
  }

  // A guide channel that has no manifest row still belongs in the grid.
  for (const guide of epg.channels ?? []) {
    if (!guide.id || seen.has(guide.id)) continue;
    const programmes = guide.programmes?.filter((programme) => isEnglishEpgText(programme.title));
    const currentFromSchedule = programmes?.find(
      (programme) => Date.parse(programme.start) <= now && Date.parse(programme.stop) > now,
    );
    const nextFromSchedule = programmes?.find((programme) => Date.parse(programme.start) > now);
    seen.add(guide.id);
    channels.push({
      id: guide.id,
      name: guide.name?.trim() || guide.id,
      flag: guide.flag,
      country: guide.country,
      epgId: guide.epgId,
      now:
        guide.now && isEnglishEpgText(guide.now.title) ? guide.now : (currentFromSchedule ?? null),
      next:
        guide.next && isEnglishEpgText(guide.next.title) ? guide.next : (nextFromSchedule ?? null),
      programmes,
      live: true,
      category: inferCategory("", guide.name ?? ""),
    });
  }

  const sorted = sortChannels(channels.filter((channel) => channel.id !== "espn-backup"));
  return {
    channels: sorted,
    epgChannels: sorted,
    generatedAt: epg.generatedAt,
  };
}

export interface SourceVariant {
  quality: string;
  url: string;
  live?: boolean;
}

export interface StreamFreeStream {
  name: string;
  category: string;
  league?: string;
  stream_key: string;
  match_timestamp: number;
  sources: SourceVariant[];
  live_sources?: SourceVariant[] | null;
  thumbnail_url?: string;
}

export function getStreamFreePlayableSources(sources: SourceVariant[] | undefined) {
  return (sources ?? []).filter((source) => {
    try {
      return new URL(source.url).protocol === "https:";
    } catch {
      return false;
    }
  });
}

export function getStreamFreeLiveSources(
  stream: Pick<StreamFreeStream, "live_sources" | "sources" | "match_timestamp">,
) {
  const liveSources = stream.live_sources?.length
    ? stream.live_sources
    : stream.sources?.filter((source) => source.live);
  if (liveSources?.length) return getStreamFreePlayableSources(liveSources);

  // Fallback: if the stream has playable sources and its match time is within
  // ±4 hours of now, treat it as live even when upstream doesn't flag live_sources.
  const now = Date.now();
  const matchTime = (stream.match_timestamp ?? 0) * 1000;
  const inLiveWindow = Math.abs(matchTime - now) < 4 * 60 * 60 * 1000;
  if (inLiveWindow) {
    return getStreamFreePlayableSources(stream.sources);
  }
  return [];
}

export interface StreamFreeStreamsResponse {
  count: number;
  streams: StreamFreeStream[];
}

export interface StreamFreeSourcesResponse {
  stream_key: string;
  sources: SourceVariant[];
  live_sources?: SourceVariant[] | null;
}

export interface StreamFreeCategoriesResponse {
  categories: string[];
}

export async function fetchStreamFreeStreams(category?: string): Promise<StreamFreeStream[]> {
  const url = category
    ? `${STREAMFREE_API_BASE}/streams?category=${encodeURIComponent(category)}`
    : `${STREAMFREE_API_BASE}/streams`;

  const response = await fetchJson<StreamFreeStreamsResponse>(url);
  if (!Array.isArray(response.streams)) {
    throw new Error("StreamFree streams response is missing its streams list");
  }
  // The list endpoint no longer embeds playback sources; each stream's
  // /sources entry carries them (plus the live flag), so fetch per key.
  return Promise.all(
    response.streams.map(async (stream) => {
      try {
        const detail = await fetchStreamFreeSources(stream.stream_key);
        if (detail?.sources?.length) {
          return { ...stream, sources: detail.sources, live_sources: detail.live_sources };
        }
      } catch {
        // A missing detail leaves the stream without playable sources.
      }
      return { ...stream, sources: stream.sources ?? [] };
    }),
  );
}

export async function fetchStreamFreeStream(streamKey: string): Promise<StreamFreeStream | null> {
  return fetchJson<StreamFreeStream>(
    `${STREAMFREE_API_BASE}/streams/${encodeURIComponent(streamKey)}`,
  );
}

export async function fetchStreamFreeSources(
  streamKey: string,
): Promise<StreamFreeSourcesResponse | null> {
  return fetchJson<StreamFreeSourcesResponse>(
    `${STREAMFREE_API_BASE}/sources/${encodeURIComponent(streamKey)}`,
  );
}

export async function fetchStreamFreeCategories(): Promise<string[]> {
  const response = await fetchJson<StreamFreeCategoriesResponse>(
    `${STREAMFREE_API_BASE}/categories`,
  );
  if (!Array.isArray(response.categories)) {
    throw new Error("StreamFree categories response is missing its categories list");
  }
  return response.categories;
}

export const LIVE_GUIDE_STALE_TIME_MS = 15 * 60 * 1000;

/**
 * zlive answers 503 `{"error":"epg warming up"}` while it rebuilds its guide.
 * Asking again before it is done only fills the console with failed requests,
 * so a 503 parks the endpoint for ten minutes; the manifest and epg.pw still
 * fill the grid in the meantime.
 */
const EPG_COOLDOWN_MS = 10 * 60 * 1000;
const EPG_COOLDOWN_KEY = "zlive-epg-cooling-until";
// zlive's EPG endpoint has been returning 503 ("epg warming up") consistently,
// so start in cooldown to avoid a guaranteed failed request on first load; we
// retry periodically and pick it up if it ever recovers. Persisted so reloads
// do not re-trigger the 503 (and its console/network noise).
function readEpgCoolingUntil(): number {
  try {
    if (typeof window === "undefined") return 0;
    const raw = window.localStorage.getItem(EPG_COOLDOWN_KEY);
    const value = raw ? Number(raw) : 0;
    return Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
}
function writeEpgCoolingUntil(value: number): void {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(EPG_COOLDOWN_KEY, String(value));
  } catch {
    // ignore storage failures (private mode, etc.)
  }
}
let epgCoolingUntil = Math.max(readEpgCoolingUntil(), Date.now() + EPG_COOLDOWN_MS);
writeEpgCoolingUntil(epgCoolingUntil);

export async function fetchLiveGuide(): Promise<LiveGuide> {
  const epg =
    Date.now() < epgCoolingUntil
      ? Promise.reject(new Error("live EPG endpoint is cooling down"))
      : fetchJson<EpgPayload>(`${LIVE_EPG_URL}&full=1`).catch((error: unknown) => {
          if (/\(503\)/.test((error as Error).message)) {
            epgCoolingUntil = Date.now() + EPG_COOLDOWN_MS;
            writeEpgCoolingUntil(epgCoolingUntil);
          }
          throw error;
        });

  // The full endpoint returns every channel's schedule in a single request.
  const [epgResult, manifestResult] = await Promise.allSettled([
    epg,
    fetchJson<ManifestPayload>(LIVE_MANIFEST_URL),
  ]);

  let channels: LiveChannel[] = [];

  if (epgResult.status === "fulfilled" || manifestResult.status === "fulfilled") {
    const baseGuide = buildLiveGuide(
      epgResult.status === "fulfilled" ? epgResult.value : {},
      manifestResult.status === "fulfilled" ? manifestResult.value : {},
    );
    channels = baseGuide.channels;
  }

  // Sort all channels together
  const sorted = sortChannels(channels);

  // Add EPG.pw as primary source for mapped channels
  const withEpgPw = await addEpgPwPrimary(sorted, Date.now());

  return {
    channels: withEpgPw,
    epgChannels: withEpgPw,
    generatedAt: undefined,
  };
}

// Fetch EPG from epg.pw as fallback for channels without EPG (mapped or unmapped)
async function addEpgPwPrimary(channels: LiveChannel[], now: number): Promise<LiveChannel[]> {
  // Only use epg.pw for channels that don't have EPG from zlive
  const channelsWithoutEpg = channels.filter((ch) => !ch.now && !ch.programmes);

  if (channelsWithoutEpg.length === 0) {
    return channels;
  }

  const BATCH_SIZE = 20;
  const updatedChannels = [...channels];

  for (let i = 0; i < channelsWithoutEpg.length; i += BATCH_SIZE) {
    const batch = channelsWithoutEpg.slice(i, i + BATCH_SIZE);

    await Promise.all(
      batch.map(async (channel) => {
        // Try exact match first
        let channelId = getEpgPwChannelId(channel.name);

        // If no exact match, try fuzzy name match
        if (!channelId) {
          const normalizedName = channel.name
            .toLowerCase()
            .replace(
              /\s*(hd|fhd|uhd|sd|4k|live|tv|channel|network|east|west|feed|us|uk|\[.*?\])\s*/g,
              "",
            );

          for (const [name, id] of Object.entries(EPG_PW_CHANNEL_IDS)) {
            const normal = name
              .toLowerCase()
              .replace(
                /\s*(hd|fhd|uhd|sd|4k|live|tv|channel|network|east|west|feed|us|uk|\[.*?\])\s*/g,
                "",
              );
            if (
              normal === normalizedName ||
              normal.includes(normalizedName) ||
              normalizedName.includes(normal)
            ) {
              channelId = id;
              break;
            }
          }
        }

        if (!channelId) return;

        try {
          const url = `${EPG_PW_API_BASE}?channel_id=${channelId}`;
          const response = await fetch(url, { cache: "no-store" });

          if (!response.ok) return;

          const data = (await response.json()) as {
            epg_list?: { start_date: string; title: string; desc: string }[];
          } | null;

          const list = data?.epg_list;
          if (list && Array.isArray(list)) {
            const currentProg = list.find((prog) => {
              const start = Date.parse(prog.start_date);
              const nextProg = list[list.indexOf(prog) + 1];
              const end = nextProg ? Date.parse(nextProg.start_date) : start + 2 * 60 * 60 * 1000;
              return now >= start && now < end;
            });

            if (currentProg) {
              const nextProg = list[list.indexOf(currentProg) + 1];
              const prog: EpgProgramme = {
                title: currentProg.title || channel.name,
                desc: currentProg.desc,
                start: currentProg.start_date,
                stop: nextProg
                  ? nextProg.start_date
                  : new Date(Date.parse(currentProg.start_date) + 2 * 60 * 60 * 1000).toISOString(),
              };

              const idx = updatedChannels.findIndex((ch) => ch.id === channel.id);
              if (idx !== -1) {
                updatedChannels[idx] = {
                  ...updatedChannels[idx],
                  now: prog,
                  next: nextProg
                    ? {
                        title: nextProg.title,
                        desc: nextProg.desc,
                        start: nextProg.start_date,
                        stop: new Date(
                          Date.parse(nextProg.start_date) + 2 * 60 * 60 * 1000,
                        ).toISOString(),
                      }
                    : null,
                  epgId: channelId,
                };
              }
            }
          }
        } catch (error) {
          console.warn(`Failed to fetch EPG.pw data for ${channel.name}:`, error);
        }
      }),
    );

    if (i + BATCH_SIZE < channelsWithoutEpg.length) {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }

  return updatedChannels;
}

export function channelProgrammes(channel: LiveChannel): EpgProgramme[] {
  const programmes: EpgProgramme[] = [];
  for (const programme of [...(channel.programmes ?? []), channel.now, channel.next]) {
    if (!programme?.start || !programme.stop) continue;
    const start = Date.parse(programme.start);
    const stop = Date.parse(programme.stop);
    if (!Number.isFinite(start) || !Number.isFinite(stop) || stop <= start) continue;
    if (programmes.some((existing) => existing.start === programme.start)) continue;
    programmes.push(programme);
  }
  programmes.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));

  return programmes.flatMap((programme, index) => {
    const start = Date.parse(programme.start);
    const stop = Date.parse(programme.stop);
    const nextStart = programmes[index + 1] ? Date.parse(programmes[index + 1].start) : stop;
    if (nextStart >= stop) return [programme];
    if (nextStart <= start) return [];
    return [{ ...programme, stop: new Date(nextStart).toISOString() }];
  });
}

export function programmeState(programme: EpgProgramme, now: number): "past" | "live" | "future" {
  if (now >= Date.parse(programme.stop)) return "past";
  if (now >= Date.parse(programme.start)) return "live";
  return "future";
}

export function programmeProgress(programme: EpgProgramme, now: number): number {
  const start = Date.parse(programme.start);
  const stop = Date.parse(programme.stop);
  if (!Number.isFinite(start) || !Number.isFinite(stop) || stop <= start) return 0;
  return Math.min(1, Math.max(0, (now - start) / (stop - start)));
}

const clockFormat = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
});

const dayFormat = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
});

const shortTimeFormat = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
});

export function formatClock(value: string | number): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? clockFormat.format(date) : "";
}

export function formatDay(value: string | number): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? dayFormat.format(date) : "";
}

export function formatTimeRange(programme: EpgProgramme): string {
  const start = new Date(programme.start);
  const stop = new Date(programme.stop);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(stop.getTime())) {
    return "Time unavailable";
  }
  if (stop <= start) return "Time unavailable";
  return `${shortTimeFormat.format(start)} – ${shortTimeFormat.format(stop)}`;
}

export function durationMinutes(programme: EpgProgramme): number {
  return Math.max(
    0,
    Math.round((Date.parse(programme.stop) - Date.parse(programme.start)) / 60000),
  );
}

export function durationLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  if (hours && rest) return `${hours}h ${rest}m`;
  if (hours) return `${hours}h`;
  return `${rest}m`;
}

export function minutesLeft(programme: EpgProgramme, now: number): number {
  return Math.max(0, Math.round((Date.parse(programme.stop) - now) / 60000));
}

export function countryMark(channel: LiveChannel): string | null {
  const code = (channel.flag || "").trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(code)) {
    return code.replace(/[A-Z]/g, (letter) => String.fromCodePoint(127397 + letter.charCodeAt(0)));
  }
  return channel.country?.trim() || null;
}
