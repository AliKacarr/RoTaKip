'use strict';

// Tefekkür › İzle › Riyazüs Salihin'in derslerini hazırlar.
//
//   node scripts/import-riyazus-salihin.js            # YouTube'dan süreleri okur, public/riyazus-salihin.json yazar
//   node scripts/import-riyazus-salihin.js --dry-run  # yalnız rapor verir, dosyaya yazmaz
//
// Gerekli ortam değişkeni: YOUTUBE_API_KEY (.env). Başlıklar ve hadis numaraları scripts/data/riyazus-salihin.js dosyasında
// elle yazılıdır. Seminerler sürüyor: oynatma listesine eklenen yeni videolar bildirilir ki tanıma yazılabilsinler.

require('dotenv').config({ quiet: true });

const fs = require('fs');
const path = require('path');

const { isPlayable } = require('../src/server/integrations/youtube/episode-finder');
const { parseIsoDurationSeconds } = require('../src/server/shared/youtube-links');
const { RIYAZUS_SALIHIN } = require('./data/riyazus-salihin');
const { fetchPlaylistItems, fetchVideoDetails } = require('./import-kuran-videolari');

const OUTPUT_FILE = path.join(__dirname, '..', 'public', 'riyazus-salihin.json');

// (53) → "53. hadis", (24, 25) → "24 ve 25. hadisler", (545, 553) → "545–553. hadisler"
function hadithText(first, last = first) {
  if (!first) return '';
  if (last === first) return `${first}. hadis`;
  return `${first}${last === first + 1 ? ' ve ' : '–'}${last}. hadisler`;
}

// Tanım + video ayrıntıları → sayfanın okuduğu biçim. Ders numaraları kanaldakilerle aynıdır; oynatılamayan atlanır.
function buildLessons({ baslik, kanalAdi, dersler }, details) {
  const skipped = [];
  const items = [];
  dersler.forEach(([no, videoId, title, firstHadith, lastHadith]) => {
    const video = details.get(videoId);
    if (!isPlayable(video)) {
      skipped.push(`${title} (${videoId})`);
      return;
    }
    items.push({
      no,
      videoId,
      baslik: title,
      konu: hadithText(firstHadith, lastHadith),
      etiket: no > 0 ? `${no}. Ders` : 'Özel Ders',
      sureSaniye: parseIsoDurationSeconds(video.contentDetails.duration)
    });
  });
  return { built: { baslik, kanalAdi, items }, skipped };
}

async function main() {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) throw new Error('YOUTUBE_API_KEY tanımlı değil (.env).');

  const known = RIYAZUS_SALIHIN.dersler.map(([, videoId]) => videoId);
  const [details, playlistItems] = await Promise.all([
    fetchVideoDetails(known, apiKey),
    fetchPlaylistItems(RIYAZUS_SALIHIN.playlistId, apiKey)
  ]);
  const { built, skipped } = buildLessons(RIYAZUS_SALIHIN, details);
  console.log(`${built.baslik}: ${built.items.length} ders`);
  skipped.forEach(text => console.warn(`  Oynatılamıyor, atlandı: ${text}`));
  playlistItems
    .filter(item => !known.includes(item.contentDetails?.videoId))
    .forEach(item => console.warn(`  Yeni ders, tanıma eklenmeli: ${item.snippet?.title} (${item.contentDetails?.videoId})`));

  if (process.argv.includes('--dry-run')) {
    console.log('Dry run: dosyaya yazılmadı.');
    return;
  }
  const output = { guncelleme: new Date().toISOString().slice(0, 10), seriler: { [RIYAZUS_SALIHIN.key]: built } };
  fs.writeFileSync(OUTPUT_FILE, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  console.log(`Yazıldı: ${path.relative(process.cwd(), OUTPUT_FILE)}`);
}

if (require.main === module) {
  main().catch(error => {
    console.error('Beklenmeyen hata:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { buildLessons, hadithText };
