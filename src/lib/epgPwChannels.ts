// EPG.pw channel ID mappings for specific channels
export const EPG_PW_CHANNEL_IDS: Record<string, string> = {
  // US News
  "CNN": "6172",
  "Fox News": "559671",
  "ABC News Live": "465150",
  "BBC News": "464746",

  // US Sports
  "ESPN": "422384",
  "NBA TV": "464912",
  "NFL Network": "465311",
  "UFC": "576482",

  // US Entertainment
  "HBO": "6617",
  "CBS": "464941",
  "AMC+": "465158",
  "Disney Channel": "465170",

  // UK Sports
  "Sky Sports Cricket": "6254",
  "Sky Sports Golf": "538884",
  "Sky Sports Mix": "6553",
  "Sky Sports Premier League": "6958",
  "Sky Sports F1": "6317",
  "Sky Sports Football": "450289",
  "Sky Sports Racing": "538892",

  // beIN Sports
  "beIN Sports 1": "532981",
  "beIN Sports 2": "532982",
  "beIN Sports 3": "532983",
  "beIN Sports 5": "532978",
  "beIN Sports 6": "532979",
  "beIN Sports 7": "532980",
  "beIN SPORTS MAX 4": "443239",
  "beIN SPORTS MAX 5": "443103",
  "beIN SPORTS MAX 6": "55982",
  "beIN SPORTS MAX 7": "55920",

  // Sky Entertainment
  "Sky Arts": "12135",
  "Sky Atlantic": "12478",
  "Sky Crime": "12394",
  "Sky Documentaries": "454797",
  "Sky Kids": "9391",
  "Sky News": "12368",
  "Sky Sci-Fi": "9381",
  "Sky Sport Calcio": "540064",
  "Sky Sport News": "76733",
  "Sky Comedy": "9187",
  "Sky One": "524289",
};

// Normalize channel name for lookup
function normalizeForEPG(name: string): string {
  return name
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/\b(us|usa|uk|hd|fhd|uhd|sd|4k|live|tv|channel|network|east|west|feed)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Get EPG.pw channel ID for a channel
export function getEpgPwChannelId(channelName: string): string | null {
  const normalized = normalizeForEPG(channelName);

  // Direct match
  if (EPG_PW_CHANNEL_IDS[channelName]) {
    return EPG_PW_CHANNEL_IDS[channelName];
  }

  // Case-insensitive match
  for (const [name, id] of Object.entries(EPG_PW_CHANNEL_IDS)) {
    if (normalizeForEPG(name) === normalized) {
      return id;
    }
  }

  return null;
}
