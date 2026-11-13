import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load the combined playlist JSON
const jsonPath = path.join(__dirname, '..', 'combined-filtered-playlist.json');
const channels = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

// Ensure all channels have urls array
for (const channel of channels) {
  if (!channel.urls || channel.urls.length === 0) {
    channel.urls = [channel.url];
  }
}

// Load logos database
const logosPath = path.join(__dirname, '..', 'tmp_logos.json');
let logosContent = fs.readFileSync(logosPath, 'utf8');
// Remove BOM if present
if (logosContent.charCodeAt(0) === 0xFEFF) {
  logosContent = logosContent.slice(1);
}
const logosData = JSON.parse(logosContent);

// Create a logo lookup map
const logoMap = new Map();
for (const logo of logosData) {
  if (logo.channel && logo.url) {
    logoMap.set(logo.channel.toLowerCase(), logo.url);
  }
}

console.log(`Loaded ${logoMap.size} logos from database`);

// Normalize channel name for logo lookup
function normalizeForLogo(name) {
  return name
    .toLowerCase()
    .replace(/\s*\((1080p|720p|sd|hd|576i|540p|360p|geo-blocked|not 24\/7)\)/gi, '')
    .replace(/\s*eastern feed/gi, '')
    .replace(/\s*west feed/gi, '')
    .replace(/\s*us\s*$/gi, '')
    .replace(/\s*usa\s*$/gi, '')
    .replace(/\s*network\s*$/gi, '')
    .replace(/\s*channel\s*$/gi, '')
    .replace(/\s*feed\s*$/gi, '')
    .replace(/\s*\[.*?\]/g, '')
    .replace(/\s*\(.*?\)/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+$/, '')
    .trim();
}

// Extract base channel name
function extractBaseName(name) {
  return name
    .replace(/\s*\(.*?\)\s*/g, '')
    .replace(/\s*\[.*?\]\s*/g, '')
    .replace(/\s*\d+p\s*$/gi, '')
    .replace(/\s*\d+i\s*$/gi, '')
    .replace(/\s*SD$/gi, '')
    .replace(/\s*HD$/gi, '')
    .replace(/\s*Eastern Feed$/gi, '')
    .replace(/\s*West Feed$/gi, '')
    .replace(/\s*US$/gi, '')
    .replace(/\s*USA$/gi, '')
    .replace(/\s*Network$/gi, '')
    .replace(/\s*Channel$/gi, '')
    .trim();
}

// Channel name mappings for logo lookup
const CHANNEL_MAPPINGS = {
  'abc': ['abc', 'abc us', 'abc network'],
  'cbs': ['cbs', 'cbs us', 'cbs network'],
  'nbc': ['nbc', 'nbc us', 'nbc network'],
  'fox': ['fox', 'fox us', 'fox network'],
  'the cw': ['cw', 'the cw', 'cw network'],
  'pbs': ['pbs', 'pbs us'],
  'telemundo': ['telemundo', 'telemundo us'],
  'univision': ['univision', 'univision us'],
  'bravo': ['bravo', 'bravo us'],
  'e!': ['e!', 'e! entertainment', 'e! us'],
  'freeform': ['freeform', 'freeform us'],
  'trutv': ['trutv', 'tru tv'],
  'adult swim': ['adult swim', 'adultswim'],
  'a&e': ['a&e', 'a and e', 'ae'],
  'oxygen': ['oxygen', 'oxygen us'],
  'investigation discovery': ['investigation discovery', 'id', 'investigation discovery us'],
  'travel channel': ['travel channel', 'travel channel us'],
  'science channel': ['science channel', 'science'],
  'own': ['own', 'oprah winfrey network'],
  'tv land': ['tv land', 'tvland'],
  'vh1': ['vh1', 'vh1 us'],
  'cmt': ['cmt', 'cmt us'],
  'tcm': ['tcm', 'turner classic movies'],
  'ifc': ['ifc', 'independent film channel'],
  'sundance tv': ['sundance tv', 'sundancetv'],
  'mgm+': ['mgm+', 'mgm plus', 'epix'],
  'smithsonian channel': ['smithsonian channel', 'smithsonian'],
  'nat geo wild': ['nat geo wild', 'national geographic wild'],
  'cooking channel': ['cooking channel', 'cooking'],
  'diy network': ['diy network', 'diy'],
  'motortrend': ['motortrend', 'motor trend'],
  'fox business': ['fox business', 'fox business network'],
  'newsnation': ['newsnation', 'news nation'],
  'hln': ['hln', 'headline news'],
  'c-span': ['c-span', 'cspan'],
  'the weather channel': ['the weather channel', 'weather channel'],
  'newsy': ['newsy'],
  'peacock sports': ['peacock sports'],
  'fanduel sports network': ['fanduel sports network', 'fanduel sports'],
  'nesn': ['nesn', 'new england sports network'],
  'marquee': ['marquee', 'marquee sports network'],
  'espn deportes': ['espn deportes'],
  'tudn': ['tudn'],
  'fanduel tv': ['fanduel tv'],
  'tvg': ['tvg'],
  'tsn2': ['tsn2'],
  'tsn3': ['tsn3'],
  'tsn4': ['tsn4'],
  'tsn5': ['tsn5'],
  'olympic channel': ['olympic channel'],
  'wwe network': ['wwe network'],
  'bbc one': ['bbc one', 'bbc1'],
  'bbc two': ['bbc two', 'bbc2'],
  'itv1': ['itv1', 'itv'],
  'channel 4': ['channel 4'],
  'channel 5': ['channel 5'],
  'sky one': ['sky one'],
  'sky max': ['sky max'],
  'sky witness': ['sky witness'],
  'sky documentaries': ['sky documentaries'],
  'premier sports 2': ['premier sports 2'],
  'setanta': ['setanta'],
  'rté one': ['rte one', 'rté one'],
  'tf1': ['tf1'],
  'm6': ['m6'],
  'canal+': ['canal+', 'canal plus'],
  'ard': ['ard'],
  'zdf': ['zdf'],
  'rtl': ['rtl'],
  'prosieben': ['prosieben'],
  'rai 1': ['rai 1', 'raiuno'],
  'canale 5': ['canale 5'],
  'la 1': ['la 1', 'tve 1'],
  'antena 3': ['antena 3'],
  'rtp1': ['rtp1'],
  'npo 1': ['npo 1'],
  'svt': ['svt'],
  'tv 2': ['tv 2', 'tv2'],
  'al arabiya': ['al arabiya', 'alarabiya'],
  'mbc 1': ['mbc 1'],
  'rt': ['rt', 'russia today'],
  'cgtn': ['cgtn'],
  'arirang': ['arirang'],
  'kbs world': ['kbs world'],
  'star plus': ['star plus', 'starplus'],
  'colors': ['colors'],
  'aaj tak': ['aaj tak'],
  'ndtv': ['ndtv'],
  'geo news': ['geo news'],
  'ary': ['ary'],
  'abc australia': ['abc australia'],
  'seven': ['seven', 'channel 7'],
  'nine': ['nine', 'channel 9'],
  'ten': ['ten', 'channel 10'],
  'cbc': ['cbc'],
  'ctv': ['ctv'],
  'global': ['global', 'global tv'],
  'supersport': ['supersport'],
  'dstv': ['dstv'],
  'canal+ afrique': ['canal+ afrique', 'canal plus afrique'],
  'globo': ['globo', 'tv globo'],
  'televisa': ['televisa'],
  'caracol': ['caracol'],
  'telefe': ['telefe'],
  'disney junior': ['disney junior'],
  'disney xd': ['disney xd'],
  'nick jr.': ['nick jr', 'nick junior'],
  'nicktoons': ['nicktoons'],
  'boomerang': ['boomerang'],
  'cartoonito': ['cartoonito'],
  'pbs kids': ['pbs kids'],
  'universal kids': ['universal kids'],
  'baby tv': ['baby tv'],
  'sesame street': ['sesame street'],
  'cocomelon': ['cocomelon'],
  'vevo': ['vevo'],
  'mtv classic': ['mtv classic'],
  'mtv hits': ['mtv hits'],
  'trace': ['trace'],
  'stingray': ['stingray']
};

// Find logo for a channel
function findLogo(channelName) {
  const baseName = extractBaseName(channelName);
  const normalized = normalizeForLogo(baseName);

  // Try direct match first
  if (logoMap.has(normalized)) {
    return logoMap.get(normalized);
  }

  // Try channel mappings
  for (const [key, aliases] of Object.entries(CHANNEL_MAPPINGS)) {
    if (normalized === normalizeForLogo(key)) {
      for (const alias of aliases) {
        const aliasNormalized = normalizeForLogo(alias);
        if (logoMap.has(aliasNormalized)) {
          return logoMap.get(aliasNormalized);
        }
      }
    }
  }

  // Try partial match
  for (const [mapKey, logoUrl] of logoMap.entries()) {
    if (mapKey.includes(normalized) || normalized.includes(mapKey)) {
      return logoUrl;
    }
  }

  return null;
}

// Update channels with logos (preserve fallback URLs)
let logosFound = 0;
for (const channel of channels) {
  // Ensure urls array exists
  if (!channel.urls || channel.urls.length === 0) {
    channel.urls = [channel.url];
  }
  // Update logo if missing
  if (!channel.logo) {
    const logo = findLogo(channel.name);
    if (logo) {
      channel.logo = logo;
      logosFound++;
    }
  }
}

console.log(`Found ${logosFound} additional logos from database`);

// Load xumo EPG for channel IDs
const xumoEpgPath = path.join(__dirname, '..', 'xumo_epg.xml');
let xumoEpgData = {};

try {
  const xumoEpgContent = fs.readFileSync(xumoEpgPath, 'utf8');
  // Parse XML to extract channel IDs
  const channelRegex = /<channel[^>]*id="([^"]+)"[^>]*>/g;
  let match;
  while ((match = channelRegex.exec(xumoEpgContent)) !== null) {
    xumoEpgData[match[1]] = true;
  }
  console.log(`Loaded ${Object.keys(xumoEpgData).length} channel IDs from xumo_epg.xml`);
} catch (e) {
  console.log('Could not parse xumo_epg.xml:', e.message);
}

// Generate final M3U with EPG support
let m3uOutput = '#EXTM3U x-tvg-url="https://raw.githubusercontent.com/iptv-org/epg/master/guides/us.xml.gz"\n';

for (const channel of channels) {
  const logo = channel.logo || '';
  const tvgId = channel.tvgId || '';
  const group = channel.group || '';
  const name = channel.name;
  const fallbackUrls = channel.urls && channel.urls.length > 1
    ? channel.urls.slice(1).join(',')
    : '';

  m3uOutput += `#EXTINF:-1 tvg-id="${tvgId}" tvg-logo="${logo}" group-title="${group}" tvg-fallback="${fallbackUrls}",${name}\n`;
  m3uOutput += `${channel.url}\n`;
}

// Write final M3U
const finalM3uPath = path.join(__dirname, '..', 'final-playlist.m3u');
fs.writeFileSync(finalM3uPath, m3uOutput);
console.log(`\nWrote final playlist to: ${finalM3uPath}`);

// Write final JSON
const finalJsonPath = path.join(__dirname, '..', 'final-playlist.json');
fs.writeFileSync(finalJsonPath, JSON.stringify(channels, null, 2));
console.log(`Wrote final JSON to: ${finalJsonPath}`);

// Report statistics
const withLogos = channels.filter(ch => ch.logo).length;
const withoutLogos = channels.filter(ch => !ch.logo).length;

console.log(`\n=== Statistics ===`);
console.log(`Total channels: ${channels.length}`);
console.log(`Channels with logos: ${withLogos} (${((withLogos / channels.length) * 100).toFixed(1)}%)`);
console.log(`Channels without logos: ${withoutLogos} (${((withoutLogos / channels.length) * 100).toFixed(1)}%)`);

if (withoutLogos > 0) {
  console.log(`\nChannels still without logos (first 20):`);
  channels.filter(ch => !ch.logo).slice(0, 20).forEach(ch => console.log(`  - ${ch.name}`));
}
