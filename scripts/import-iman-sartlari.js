'use strict';

// Tefekkür › İzle › İmanın Şartları'nın videolarını hazırlar.
//
//   node scripts/import-iman-sartlari.js            # YouTube'dan süreleri okur, public/iman-sartlari.json yazar
//   node scripts/import-iman-sartlari.js --dry-run  # yalnız rapor verir, dosyaya yazmaz
//
// Gerekli ortam değişkeni: YOUTUBE_API_KEY (.env). Videolar, sade başlıklar ve konular scripts/data/iman-sartlari.js
// dosyasında elle yazılıdır; script oynatılamayanı atlar, kaynak oynatma listelerine sonradan eklenen videoları bildirir.

require('dotenv').config({ quiet: true });

const fs = require('fs');
const path = require('path');

const { parseIsoDurationSeconds } = require('../src/server/shared/youtube-links');
const { GIRIS_LISTESI, IMAN_SARTLARI } = require('./data/iman-sartlari');
const { isPlayable } = require('./import-belgeseller');
const { fetchPlaylistItems, fetchVideoDetails } = require('./import-kuran-videolari');

const OUTPUT_FILE = path.join(__dirname, '..', 'public', 'iman-sartlari.json');

// Bir şart + video ayrıntıları → `iman-<şart>` serisi. Oynatılamayan atlanır, numaralar kesintisiz sürer.
function buildSeries({ baslik, videolar }, details) {
  const skipped = [];
  const items = [];
  Object.entries(videolar).forEach(([videoId, { baslik: title, konu = '' }]) => {
    const video = details.get(videoId);
    if (!isPlayable(video)) {
      skipped.push(`${title} (${videoId})`);
      return;
    }
    items.push({
      no: items.length + 1,
      videoId,
      baslik: title,
      konu,
      sureSaniye: parseIsoDurationSeconds(video.contentDetails.duration),
      etiket: `${items.length + 1}. Video`,
      kanalAdi: String(video.snippet?.channelTitle || '').trim()
    });
  });
  return { built: { baslik, items }, skipped };
}

// Kaynak listelerde olup tanımda ne alınmış ne de hariç tutulmuş videolar.
function findUnreviewed(groups, playlistItems) {
  const known = new Set(groups.flatMap(group => Object.keys(group.videolar)));
  const excluded = groups.map(group => group.haricBaslik).filter(Boolean);
  return playlistItems.filter(({ contentDetails, snippet }) => (
    contentDetails?.videoId && !known.has(contentDetails.videoId) && !excluded.some(pattern => pattern.test(snippet?.title || ''))
  ));
}

async function main() {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) throw new Error('YOUTUBE_API_KEY tanımlı değil (.env).');

  const lists = [GIRIS_LISTESI, ...IMAN_SARTLARI.flatMap(group => group.listeler)];
  const [details, sources] = await Promise.all([
    fetchVideoDetails(IMAN_SARTLARI.flatMap(group => Object.keys(group.videolar)), apiKey),
    Promise.all(lists.map(id => fetchPlaylistItems(id, apiKey)))
  ]);

  const seriler = {};
  IMAN_SARTLARI.forEach(group => {
    const { built, skipped } = buildSeries(group, details);
    seriler[`iman-${group.key}`] = built;
    console.log(`${group.baslik}: ${built.items.length} video`);
    skipped.forEach(text => console.warn(`  Oynatılamıyor, atlandı: ${text}`));
  });
  findUnreviewed(IMAN_SARTLARI, sources.flat()).forEach(item => {
    console.warn(`  Listede yeni video: ${item.snippet?.title} (${item.contentDetails.videoId})`);
  });

  if (process.argv.includes('--dry-run')) {
    console.log('Dry run: dosyaya yazılmadı.');
    return;
  }
  const output = { guncelleme: new Date().toISOString().slice(0, 10), seriler };
  fs.writeFileSync(OUTPUT_FILE, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  console.log(`Yazıldı: ${path.relative(process.cwd(), OUTPUT_FILE)}`);
}

if (require.main === module) {
  main().catch(error => {
    console.error('Beklenmeyen hata:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { buildSeries, findUnreviewed };
