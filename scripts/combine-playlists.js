import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// User's specified channels - EXACT MATCH ONLY
const CHANNELS_TO_INCLUDE = new Set([
  // US broadcast
  'ABC', 'CBS', 'NBC', 'FOX', 'The CW', 'PBS', 'Telemundo', 'Univision', 'UniMás', 'MeTV', 'Antenna TV',

  // US cable
  'Bravo', 'E!', 'Freeform', 'TruTV', 'Adult Swim', 'A&E', 'Oxygen', 'Investigation Discovery',
  'Travel Channel', 'Science Channel', 'OWN', 'TV Land', 'VH1', 'CMT', 'TCM', 'IFC',
  'Sundance TV', 'MGM+', 'Smithsonian Channel', 'Nat Geo Wild', 'Cooking Channel', 'DIY Network', 'MotorTrend',

  // News
  'Fox Business', 'NewsNation', 'HLN', 'C-SPAN', 'The Weather Channel', 'Newsy',

  // Sports
  'Peacock Sports', 'FanDuel Sports Network', 'NESN', 'Marquee', 'ESPN Deportes', 'TUDN',
  'FanDuel TV', 'TVG', 'TSN2', 'TSN3', 'TSN4', 'TSN5', 'Olympic Channel', 'WWE Network',

  // UK and Ireland
  'BBC One', 'BBC Two', 'ITV1', 'Channel 4', 'Channel 5', 'Sky One', 'Sky Max', 'Sky Witness',
  'Sky Documentaries', 'Premier Sports 2', 'Setanta', 'RTÉ One',

  // Europe
  'TF1', 'M6', 'Canal+', 'ARD', 'ZDF', 'RTL', 'ProSieben', 'Rai 1', 'Canale 5', 'La 1',
  'Antena 3', 'RTP1', 'NPO 1', 'SVT', 'TV 2',

  // Middle East, Asia, Oceania, Canada
  'Al Arabiya', 'MBC 1', 'RT', 'CGTN', 'Arirang', 'KBS World', 'Star Plus', 'Colors',
  'Aaj Tak', 'NDTV', 'Geo News', 'ARY', 'ABC Australia', 'Seven', 'Nine', 'Ten', 'CBC', 'CTV', 'Global',

  // Africa and Latin America
  'SuperSport', 'DStv', 'Canal+ Afrique', 'Globo', 'Televisa', 'Caracol', 'Telefe',

  // Kids
  'Disney Junior', 'Disney XD', 'Nick Jr.', 'Nicktoons', 'Boomerang', 'Cartoonito', 'PBS Kids',
  'Universal Kids', 'Baby TV', 'Sesame Street', 'Cocomelon',

  // Music
  'Vevo', 'MTV Classic', 'MTV Hits', 'Trace', 'Stingray',

  // Free streaming (FAST)
  'Freevee', 'Pluto TV Movies', 'Pluto TV Comedy', 'Bounce', 'Grit', 'Laff', 'Heroes & Icons',
  'Cozi TV', 'Comet', 'Charge', 'getTV', 'Decades', 'Reelz', 'Ovation'
]);

// Normalize channel name for matching - more aggressive to merge variations
function normalizeChannelName(name) {
  return name.toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^\w\s-]/g, '')
    .replace(/\b(us|usa|uk|hd|fhd|uhd|sd|4k|live|tv|channel|network|east|west|feed|emea|aus|global|plus)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Check if channel matches any in our list
function isChannelIncluded(name) {
  const normalized = normalizeChannelName(name);

  // Direct match
  if (CHANNELS_TO_INCLUDE[name]) return true;

  // Fuzzy match against all included channels
  for (const included of Object.keys(CHANNELS_TO_INCLUDE)) {
    const includedNormalized = normalizeChannelName(included);
    if (normalized === includedNormalized) return true;
    if (normalized.includes(includedNormalized) || includedNormalized.includes(normalized)) {
      return true;
    }
  }

  return false;
}

// Parse M3U file
function parseM3U(content) {
  const channels = [];
  const lines = content.split('\n');
  let currentChannel = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    if (line.startsWith('#EXTINF:')) {
      currentChannel = {};

      // Extract tvg-name
      const tvgNameMatch = line.match(/tvg-name="([^"]*)"/);
      if (tvgNameMatch) {
        currentChannel.name = tvgNameMatch[1];
      }

      // Extract tvg-logo
      const tvgLogoMatch = line.match(/tvg-logo="([^"]*)"/);
      if (tvgLogoMatch) {
        currentChannel.logo = tvgLogoMatch[1];
      }

      // Extract tvg-id
      const tvgIdMatch = line.match(/tvg-id="([^"]*)"/);
      if (tvgIdMatch) {
        currentChannel.tvgId = tvgIdMatch[1];
      }

      // Extract group-title
      const groupMatch = line.match(/group-title="([^"]*)"/);
      if (groupMatch) {
        currentChannel.group = groupMatch[1];
      }

      // Extract channel name after comma
      const commaIndex = line.lastIndexOf(',');
      if (commaIndex !== -1) {
        const nameAfterComma = line.substring(commaIndex + 1).trim();
        if (!currentChannel.name) {
          currentChannel.name = nameAfterComma;
        }
      }
    } else if (line && !line.startsWith('#') && currentChannel) {
      currentChannel.url = line;
      channels.push(currentChannel);
      currentChannel = null;
    }
  }

  return channels;
}

// Parse JSON file
function parseJSON(content) {
  try {
    const data = JSON.parse(content);
    if (Array.isArray(data)) {
      return data.map(item => ({
        name: item.name || item.channel || item.title,
        url: item.url || item.stream || item.link,
        logo: item.logo || item.tvgLogo || item.icon,
        tvgId: item.tvgId || item.id,
        group: item.group || item.category || item.groupTitle
      })).filter(ch => ch.name && ch.url);
    }
    return [];
  } catch (e) {
    console.error('Error parsing JSON:', e.message);
    return [];
  }
}

// Load and parse a file
function loadFile(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    const ext = path.extname(filePath).toLowerCase();

    if (ext === '.json') {
      return parseJSON(content);
    } else if (ext === '.m3u' || ext === '.m3u8') {
      return parseM3U(content);
    }

    return [];
  } catch (e) {
    console.error(`Error loading ${filePath}:`, e.message);
    return [];
  }
}

// Main processing
const rootDir = path.join(__dirname, '..');
const playlistFiles = [
  'SOFAST.m3u',
  'TVPass.m3u',
  'UDPTV.m3u',
  'channels.json',
  'hilaytv.m3u',
  'samsung.m3u',
  'xumo_playlist.m3u',
  'popular-general-iptv.m3u',
  'popular-kids-iptv.m3u',
  'popular-news-iptv.m3u',
  'popular-sports-iptv.m3u'
];

const allChannels = [];

for (const file of playlistFiles) {
  const filePath = path.join(rootDir, file);
  console.log(`Loading ${file}...`);

  const channels = loadFile(filePath);
  console.log(`  Found ${channels.length} channels`);

  for (const channel of channels) {
    // Check if channel is in our inclusion list
    if (channel.name && isChannelIncluded(channel.name)) {
      allChannels.push(channel);
    }
  }
}

console.log(`\nTotal matching channels (with duplicates): ${allChannels.length}`);

// Group by normalized name to merge all URLs as fallbacks
const channelGroups = {};
for (const channel of allChannels) {
  const normalizedName = normalizeChannelName(channel.name);

  if (!channelGroups[normalizedName]) {
    channelGroups[normalizedName] = {
      name: channel.name,
      urls: new Set(),
      logos: new Set(),
      tvgIds: new Set(),
      groups: new Set()
    };
  }

  const group = channelGroups[normalizedName];
  group.urls.add(channel.url);
  if (channel.logo) group.logos.add(channel.logo);
  if (channel.tvgId) group.tvgIds.add(channel.tvgId);
  if (channel.group) group.groups.add(channel.group);
}

// Merge groups into final channels with all URLs as fallbacks
const finalChannels = [];
for (const [name, group] of Object.entries(channelGroups)) {
  const urlArray = Array.from(group.urls);
  const logoArray = Array.from(group.logos);
  const tvgIdArray = Array.from(group.tvgIds);
  const groupArray = Array.from(group.groups);

  // Prefer first non-empty logo
  const logo = logoArray.find(l => l) || '';

  // Use first tvgId
  const tvgId = tvgIdArray[0] || '';

  // Use first group
  const groupTitle = groupArray[0] || '';

  // Keep the original name from the first channel in this group
  finalChannels.push({
    name: group.name,
    url: urlArray[0], // Primary URL
    urls: urlArray, // All URLs as fallbacks
    logo,
    tvgId,
    group: groupTitle
  });
}

console.log(`Total unique channels after merging (with fallback URLs): ${finalChannels.length}`);

// Report channels with multiple URLs
const multiUrlChannels = finalChannels.filter(ch => ch.urls && ch.urls.length > 1);
console.log(`Channels with multiple fallback URLs: ${multiUrlChannels.length}`);
if (multiUrlChannels.length > 0) {
  console.log(`\nTop 10 channels with most fallback URLs:`);
  multiUrlChannels
    .sort((a, b) => b.urls.length - a.urls.length)
    .slice(0, 10)
    .forEach(ch => {
      console.log(`  ${ch.name}: ${ch.urls.length} URLs`);
    });
}

// Generate M3U output
let m3uOutput = '#EXTM3U\n';

for (const channel of finalChannels) {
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

// Write output
const outputPath = path.join(rootDir, 'combined-filtered-playlist.m3u');
fs.writeFileSync(outputPath, m3uOutput);
console.log(`\nWrote combined playlist to: ${outputPath}`);

// Also write JSON for easier processing
const jsonOutput = JSON.stringify(finalChannels, null, 2);
const jsonPath = path.join(rootDir, 'combined-filtered-playlist.json');
fs.writeFileSync(jsonPath, jsonOutput);
console.log(`Wrote JSON to: ${jsonPath}`);

// Report channels without logos
const withoutLogos = finalChannels.filter(ch => !ch.logo);
console.log(`\nChannels without logos: ${withoutLogos.length}`);
withoutLogos.forEach(ch => console.log(`  - ${ch.name}`));
