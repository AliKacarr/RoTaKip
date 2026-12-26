'use strict';

// Tefekkür › Günün tefekkürü'nün (`?bolum=gunun-tefekkuru`) videolarını ve ayetlerini hazırlar.
//
//   node scripts/import-gunun-tefekkuru.js            # public/gunun-tefekkuru.json yazar
//   node scripts/import-gunun-tefekkuru.js --dry-run  # yalnız rapor verir, dosyaya yazmaz
//
// Gerekli ortam değişkenleri: YOUTUBE_API_KEY, MONGO_URI, DB_NAME (.env). Videolar ve ayet numaraları
// scripts/data/gunun-tefekkuru.js dosyasındadır. Arapça metin ve meal Kitaplık'taki Kur'an-ı Kerim'den (book_sections;
// yalnız okunur) olduğu gibi alınır. Oynatılamayan video atlanır; oynatma listesine sonradan eklenenler bildirilir.

require('dotenv').config({ quiet: true });

const fs = require('fs');
const path = require('path');

const { parseIsoDurationSeconds } = require('../src/server/shared/youtube-links');
const { OYNATMA_LISTESI, TEFEKKURLER } = require('./data/gunun-tefekkuru');
const { isPlayable } = require('./import-belgeseller');
const { fetchPlaylistItems, fetchVideoDetails } = require('./import-kuran-videolari');

const OUTPUT_FILE = path.join(__dirname, '..', 'public', 'gunun-tefekkuru.json');
const QURAN_SLUG = 'kuran-i-kerim';
// Kapak resminin en büyüğü; her videoda bulunmaz.
const COVERS = [['maxres', 'maxresdefault'], ['standard', 'sddefault'], ['high', 'hqdefault']];

// Meali birlikte verilen ayetler (`mealTo`) ancak birlikte alınabilir.
function buildVerse(surah, [, from, to = from]) {
  const verses = surah.ayat.filter(({ n }) => n >= from && n <= to);
  if (verses.length !== to - from + 1) throw new Error(`Eksik ayet: ${surah.title} ${from}-${to}`);
  if (!verses[0].meal || verses.some(({ mealTo }) => mealTo > to) || verses.some(({ meal, mealFrom }) => !meal && !(mealFrom >= from))) {
    throw new Error(`Meal bu aralığa uymuyor: ${surah.title} ${from}-${to}`);
  }
  return {
    // Sure başındaki besmele ilk ayetin metnine bitişiktir; ayetin parçası değildir.
    ar: verses.map(({ n, ar }) => (n === 1 && surah.besmele === 'ayet-basi' ? ar.split(' ').slice(4).join(' ') : ar)),
    meal: verses.map(({ meal }) => meal).filter(Boolean).join(' '),
    kaynak: `${surah.title} Suresi, ${from === to ? `${from}. ayet` : `${from}-${to}. ayetler`}`
  };
}

function buildItems(definitions, details, surahs) {
  const skipped = [];
  const items = [];
  definitions.forEach(({ key, videoId, baslik, ayet }) => {
    const video = details.get(videoId);
    if (!isPlayable(video)) {
      skipped.push(`${baslik} (${videoId})`);
      return;
    }
    const thumbnails = video.snippet?.thumbnails || {};
    items.push({
      key,
      videoId,
      baslik,
      kanalAdi: String(video.snippet?.channelTitle || '').trim(),
      sureSaniye: parseIsoDurationSeconds(video.contentDetails.duration),
      kapak: (COVERS.find(([size]) => thumbnails[size]) || COVERS.at(-1))[1],
      ayet: buildVerse(surahs.get(ayet[0]), ayet)
    });
  });
  return { items, skipped };
}

async function fetchSurahs(numbers) {
  const { MongoClient } = require('mongodb');
  const client = new MongoClient(process.env.MONGO_URI);
  try {
    await client.connect();
    const surahs = await client.db(process.env.DB_NAME).collection('book_sections')
      .find({ book: QURAN_SLUG, index: { $in: numbers } }, { projection: { index: 1, title: 1, besmele: 1, 'ayat.n': 1, 'ayat.ar': 1, 'ayat.meal': 1, 'ayat.mealTo': 1, 'ayat.mealFrom': 1 } })
      .toArray();
    return new Map(surahs.map(surah => [surah.index, surah]));
  } finally {
    await client.close();
  }
}

async function main() {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) throw new Error('YOUTUBE_API_KEY tanımlı değil (.env).');
  const [details, playlist, surahs] = await Promise.all([
    fetchVideoDetails(TEFEKKURLER.map(({ videoId }) => videoId), apiKey),
    fetchPlaylistItems(OYNATMA_LISTESI, apiKey),
    fetchSurahs([...new Set(TEFEKKURLER.map(({ ayet }) => ayet[0]))])
  ]);

  const { items, skipped } = buildItems(TEFEKKURLER, details, surahs);
  skipped.forEach(text => console.warn(`Oynatılamıyor, atlandı: ${text}`));
  const known = new Set(TEFEKKURLER.map(({ videoId }) => videoId));
  playlist.filter(item => !known.has(item.contentDetails?.videoId))
    .forEach(item => console.warn(`Listede yeni video: ${item.snippet?.title} (${item.contentDetails?.videoId})`));
  items.forEach(({ baslik, ayet }) => console.log(`${baslik} → ${ayet.kaynak}`));

  if (process.argv.includes('--dry-run')) {
    console.log('Dry run: dosyaya yazılmadı.');
    return;
  }
  fs.writeFileSync(OUTPUT_FILE, `${JSON.stringify({ guncelleme: new Date().toISOString().slice(0, 10), items }, null, 2)}\n`, 'utf8');
  console.log(`Yazıldı: ${path.relative(process.cwd(), OUTPUT_FILE)}`);
}

if (require.main === module) {
  main().catch(error => {
    console.error('Beklenmeyen hata:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { buildItems, buildVerse };
