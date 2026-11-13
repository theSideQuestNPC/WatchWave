import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load final playlist
const jsonPath = path.join(__dirname, '..', 'final-playlist.json');
const channels = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

// Parse xumo_epg.xml
const xumoEpgPath = path.join(__dirname, '..', 'xumo_epg.xml');
const xumoEpgContent = fs.readFileSync(xumoEpgPath, 'utf8');

// Extract channel information from xumo EPG
const xumoChannels = [];
const channelRegex = /<channel[^>]*>([\s\S]*?)<\/channel>/g;
let match;

while ((match = channelRegex.exec(xumoEpgContent)) !== null) {
  const channelBlock = match[1];

  const idMatch = channelBlock.match(/<display-name>([^<]+)<\/display-name>/);
  const iconMatch = channelBlock.match(/<icon src="([^"]+)"/);

  if (idMatch) {
    xumoChannels.push({
      name: idMatch[1],
      icon: iconMatch ? iconMatch[1] : null
    });
  }
}

console.log(`Extracted ${xumoChannels.length} channels from xumo_epg.xml`);

// Create EPG configuration file
const epgConfig = {
  'xumo': {
    'url': 'file://' + xumoEpgPath,
    'type': 'xml'
  },
  'iptv-org': {
    'url': 'https://raw.githubusercontent.com/iptv-org/epg/master/guides/us.xml.gz',
    'type': 'gz'
  },
  'epg-pw': {
    'url': 'https://epg.pw/epg.xml',
    'type': 'xml'
  }
};

const epgConfigPath = path.join(__dirname, '..', 'epg-config.json');
fs.writeFileSync(epgConfigPath, JSON.stringify(epgConfig, null, 2));
console.log(`Wrote EPG config to: ${epgConfigPath}`);

// Update channels with xumo channel IDs where possible
let updatedCount = 0;
for (const channel of channels) {
  // Ensure urls array exists
  if (!channel.urls || channel.urls.length === 0) {
    channel.urls = [channel.url];
  }

  const normalizedName = channel.name.toLowerCase().replace(/\s+/g, ' ').trim();

  for (const xumoChannel of xumoChannels) {
    const xumoNormalizedName = xumoChannel.name.toLowerCase().replace(/\s+/g, ' ').trim();

    if (normalizedName === xumoNormalizedName ||
        normalizedName.includes(xumoNormalizedName) ||
        xumoNormalizedName.includes(normalizedName)) {

      if (!channel.tvgId) {
        channel.tvgId = xumoChannel.name;
        updatedCount++;
      }

      if (!channel.logo && xumoChannel.icon) {
        channel.logo = xumoChannel.icon;
      }

      break;
    }
  }
}

console.log(`Updated ${updatedCount} channels with xumo IDs`);

// Write updated playlist
const updatedJsonPath = path.join(__dirname, '..', 'final-playlist-with-epg.json');
fs.writeFileSync(updatedJsonPath, JSON.stringify(channels, null, 2));
console.log(`Wrote updated playlist to: ${updatedJsonPath}`);

// Generate M3U with EPG URLs
let m3uOutput = '#EXTM3U\n';
m3uOutput += '#EXT-X-SESSION-DATA:DATA-ID="epg.xumo",VALUE="file://' + xumoEpgPath + '"\n';
m3uOutput += '#EXT-X-SESSION-DATA:DATA-ID="epg.iptv-org",VALUE="https://raw.githubusercontent.com/iptv-org/epg/master/guides/us.xml.gz"\n';
m3uOutput += '#EXT-X-SESSION-DATA:DATA-ID="epg.epg-pw",VALUE="https://epg.pw/epg.xml"\n';
m3uOutput += '\n';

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

const finalM3uPath = path.join(__dirname, '..', 'final-playlist-with-epg.m3u');
fs.writeFileSync(finalM3uPath, m3uOutput);
console.log(`Wrote final M3U with EPG to: ${finalM3uPath}`);

// Create a simple HTML viewer for the playlist
const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>IPTV Playlist Viewer</title>
    <style>
        body {
            font-family: Arial, sans-serif;
            max-width: 1200px;
            margin: 0 auto;
            padding: 20px;
            background: #f5f5f5;
        }
        h1 {
            color: #333;
        }
        .stats {
            background: white;
            padding: 15px;
            border-radius: 8px;
            margin-bottom: 20px;
            box-shadow: 0 2px 4px rgba(0,0,0,0.1);
        }
        .channel-grid {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
            gap: 15px;
        }
        .channel-card {
            background: white;
            padding: 15px;
            border-radius: 8px;
            box-shadow: 0 2px 4px rgba(0,0,0,0.1);
            text-align: center;
        }
        .channel-logo {
            width: 100px;
            height: 60px;
            object-fit: contain;
            margin-bottom: 10px;
        }
        .channel-name {
            font-weight: bold;
            margin-bottom: 5px;
            word-wrap: break-word;
        }
        .channel-group {
            color: #666;
            font-size: 12px;
        }
        .no-logo {
            background: #eee;
            display: flex;
            align-items: center;
            justify-content: center;
            color: #999;
            font-size: 12px;
        }
    </style>
</head>
<body>
    <h1>IPTV Playlist Viewer</h1>
    <div class="stats">
        <strong>Total Channels:</strong> ${channels.length}<br>
        <strong>With Logos:</strong> ${channels.filter(c => c.logo).length}<br>
        <strong>Without Logos:</strong> ${channels.filter(c => !c.logo).length}
    </div>
    <div class="channel-grid">
${channels.map(channel => `
        <div class="channel-card">
            ${channel.logo
                ? `<img src="${channel.logo}" alt="${channel.name}" class="channel-logo" onerror="this.style.display='none'">`
                : `<div class="channel-logo no-logo">No Logo</div>`
            }
            <div class="channel-name">${channel.name}</div>
            <div class="channel-group">${channel.group || 'Uncategorized'}</div>
        </div>
`).join('')}
    </div>
</body>
</html>`;

const htmlPath = path.join(__dirname, '..', 'playlist-viewer.html');
fs.writeFileSync(htmlPath, htmlContent);
console.log(`Wrote HTML viewer to: ${htmlPath}`);

console.log('\n=== EPG Setup Complete ===');
console.log('Playlist files:');
console.log('  - final-playlist-with-epg.m3u (M3U with EPG URLs)');
console.log('  - final-playlist-with-epg.json (JSON with channel IDs)');
console.log('  - epg-config.json (EPG configuration)');
console.log('  - playlist-viewer.html (HTML viewer)');
