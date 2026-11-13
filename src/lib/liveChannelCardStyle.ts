import { getCategoryCardTextColor } from "@/lib/categories";
import type { LiveChannel } from "@/lib/liveTv";

const CHANNEL_CARD_COLORS: Record<string, string> = {
  abc: "#315c3d",
  bravo: "#d8a6b1",
  cbs: "#f3ead8",
  cnn: "#c8102e",
  "comedy central": "#e9c7d1",
  "discovery channel": "#8fae8c",
  disney: "#243d63",
  "fox sports": "#b6c7a6",
  fox: "#ddb8c3",
  espn: "#c8102e",
  "fox news": "#314c70",
  hbo: "#80546c",
  history: "#c9b994",
  "national geographic": "#e4c66b",
  nba: "#d7c6a9",
  nbc: "#557ca5",
  "nbc news": "#506c62",
  news: "#b86f7d",
  nfl: "#174a8b",
  nickelodeon: "#edbd8c",
  pbs: "#aac9c2",
  syfy: "#8194b4",
  tbs: "#c98779",
  tnt: "#b9829e",
  usa: "#b8a5c9",
};
const FALLBACK_CARD_COLORS = [
  "#527650",
  "#d8a6b1",
  "#f3ead8",
  "#8b6f9c",
  "#c98779",
  "#557ca5",
  "#c9b994",
  "#506c62",
  "#e4c66b",
  "#b86f7d",
  "#aac9c2",
  "#80546c",
  "#edbd8c",
  "#8194b4",
  "#315c3d",
  "#b8a5c9",
];
const WHITE_LOGO_CHANNELS = new Set(["cnn", "espn"]);
const SMALL_LOGO_CHANNELS = new Set([
  "abc",
  "cbs",
  "fox news",
  "nba",
  "nbc",
  "nbc news",
  "nickelodeon",
]);

export function normalizedChannelName(name: string) {
  return name
    .toLowerCase()
    .replace(/\b(hd|fhd|uhd|sd|4k|usa|us|east|west|live|tv|channel|network|feed)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function colorIndex(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return hash % FALLBACK_CARD_COLORS.length;
}

export function getLiveChannelCardStyle(channel: LiveChannel, index: number) {
  const name = normalizedChannelName(channel.name);
  const backgroundColor =
    CHANNEL_CARD_COLORS[name] ??
    (name.includes("news")
      ? CHANNEL_CARD_COLORS.news
      : FALLBACK_CARD_COLORS[colorIndex(name || String(index))]);

  return {
    backgroundColor,
    color: getCategoryCardTextColor(backgroundColor, backgroundColor),
    whiteLogo: WHITE_LOGO_CHANNELS.has(name),
    smallLogo: SMALL_LOGO_CHANNELS.has(name) || name.includes("news"),
  };
}
