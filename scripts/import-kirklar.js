'use strict';

// Tefekkür › Dinle › 40'lar'ın bölümlerini (40 Hadis, 40 Hadise, 40 Öncü) hazırlar.
//
//   node scripts/import-kirklar.js            # YouTube'dan süreleri okur, public/40lar.json yazar
//   node scripts/import-kirklar.js --dry-run  # yalnız rapor verir, dosyaya yazmaz
//
// Gerekli ortam değişkeni: YOUTUBE_API_KEY (.env). Videolar, sade başlıklar ve konular scripts/data/kirklar.js
// dosyasında elle yazılıdır. 40 Hadis'in yeni bölümlerini sunucu kendisi ekler (kirklar.service.js); script de onları
// bildirir ki sade başlık ve konularıyla tanıma yazılabilsinler.

require('dotenv').config({ quiet: true });

const fs = require('fs');
const path = require('path');

const { createEpisodeFinder, isPlayable } = require('../src/server/integrations/youtube/episode-finder');
const { parseIsoDurationSeconds } = require('../src/server/shared/youtube-links');
const { KIRKLAR } = require('./data/kirklar');
const { fetchVideoDetails } = require('./import-kuran-videolari');

const OUTPUT_FILE = path.join(__dirname, '..', 'public', '40lar.json');
const CHANNEL_ID = 'UCy8aOYFayWzwENIOro8kJnQ';

// Bir seri + video ayrıntıları → sayfanın okuduğu biçim. Oynatılamayan atlanır, sonrakilerin numarası kaymaz (numaralar
// kanaldakilerle aynıdır).
function buildSeries({ baslik, kanalAdi = 'Bekir Develi', bolumler }, details) {
  const skipped = [];
  const items = [];
  bolumler.forEach(([videoId, title, konu], index) => {
    const video = details.get(videoId);
    if (!isPlayable(video)) {
      skipped.push(`${title} (${videoId})`);
      return;
    }
    items.push({ no: index + 1, videoId, baslik: title, konu: konu || '', sureSaniye: parseIsoDurationSeconds(video.contentDetails.duration) });
  });
  return { built: { baslik, kanalAdi, items }, skipped };
}

async function main() {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) throw new Error('YOUTUBE_API_KEY tanımlı değil (.env).');

  const { findNewEpisodes } = createEpisodeFinder({ apiKey });
  const ongoing = KIRKLAR[0];
  const [details, fresh] = await Promise.all([
    fetchVideoDetails(KIRKLAR.flatMap(series => series.bolumler.map(([videoId]) => videoId)), apiKey),
    findNewEpisodes({ channelId: CHANNEL_ID, series: ongoing.baslik, after: ongoing.bolumler.length })
  ]);

  const seriler = {};
  KIRKLAR.forEach(series => {
    const { built, skipped } = buildSeries(series, details);
    seriler[series.key] = built;
    console.log(`${series.baslik}: ${built.items.length} bölüm`);
    skipped.forEach(text => console.warn(`  Oynatılamıyor, atlandı: ${text}`));
  });
  fresh.forEach(({ no, videoId, baslik }) => console.warn(`  Yeni bölüm, tanıma eklenmeli: ${no}. ${baslik} (${videoId})`));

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

module.exports = { buildSeries };
