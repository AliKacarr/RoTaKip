'use strict';

// Tefekkür › İzle › Esmaül Hüsna'nın videolarını hazırlar.
//
//   node scripts/import-esma-videolari.js            # YouTube'dan süreleri okur, public/esma-videolari.json yazar
//   node scripts/import-esma-videolari.js --dry-run  # yalnız rapor verir, dosyaya yazmaz
//
// Gerekli ortam değişkeni: YOUTUBE_API_KEY (.env). İsimler, anlamlar ve video bağlantıları public/esmaulhusna.json
// dosyasındadır; bir ismin videosu orada değiştirilince bu script yeniden çalıştırılır. Birkaç ismi birlikte anlatan
// video (69–70: El-Kadir ve El-Muktedir) sayfada tek satırdır.
// (scripts/import-esmaulhusna-videolari.js ayrıdır: aynı videoları Videolar sekmesinin veritabanına ekler.)

require('dotenv').config({ quiet: true });

const fs = require('fs');
const path = require('path');

const { extractYoutubeVideoId, parseIsoDurationSeconds } = require('../src/server/shared/youtube-links');
const { isPlayable } = require('./import-belgeseller');
const { fetchVideoDetails } = require('./import-kuran-videolari');

const NAMES_FILE = path.join(__dirname, '..', 'public', 'esmaulhusna.json');
const OUTPUT_FILE = path.join(__dirname, '..', 'public', 'esma-videolari.json');
const SERIES_KEY = 'esma-izle';

// "ZÜ'L-CELALİ VE'L-İKRAM" → "Zü'l-Celali ve'l-İkram"
function nameTitle(name) {
  return name
    .toLocaleLowerCase('tr')
    .replace(/(^|[\s-])(\S)/g, (_match, separator, letter) => separator + letter.toLocaleUpperCase('tr'))
    .replace(/ Ve'l-/g, ' ve\'l-');
}

// ["A", "B", "C"] → "A, B ve C"
function joinNames(names) {
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} ve ${names.at(-1)}` : names[0];
}

// Art arda gelen ve videosu aynı olan isimler tek kayıtta toplanır.
function groupByVideo(entries) {
  const groups = [];
  entries.forEach(entry => {
    const videoId = extractYoutubeVideoId(entry.esmaulhusna_video_url);
    const last = groups.at(-1);
    if (last && last.videoId === videoId) last.names.push(entry);
    else groups.push({ videoId, names: [entry] });
  });
  return groups;
}

// İsimler + video ayrıntıları → sayfadaki videolar. `no` ilk ismin sırasıdır; `isimler` yalnız birkaç isimli videoda vardır.
function buildItems(entries, details) {
  const items = [];
  const skipped = [];
  groupByVideo(entries).forEach(({ videoId, names }) => {
    const titles = names.map(name => nameTitle(name.esmaulhusna_name));
    const video = details.get(videoId);
    if (!isPlayable(video)) {
      skipped.push(`${joinNames(titles)} (${videoId || 'bağlantı yok'})`);
      return;
    }
    const numbers = names.map(name => name.id);
    const several = names.length > 1;
    items.push({
      no: numbers[0],
      videoId,
      baslik: joinNames(titles),
      arapca: names.map(name => name.esmaulhusna_arabic).join(' · '),
      konu: names.map((name, index) => `${several ? `${titles[index]}: ` : ''}${name.esmaulhusna_description}`).join('\n'),
      sureSaniye: parseIsoDurationSeconds(video.contentDetails.duration),
      etiket: `${several ? `${numbers[0]}–${numbers.at(-1)}` : numbers[0]}. İsim`,
      kanalAdi: String(video.snippet?.channelTitle || '').trim(),
      ...(several ? { isimler: numbers } : {})
    });
  });
  return { items, skipped };
}

async function main() {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) throw new Error('YOUTUBE_API_KEY tanımlı değil (.env).');

  const entries = JSON.parse(fs.readFileSync(NAMES_FILE, 'utf8'));
  const videoIds = groupByVideo(entries).map(group => group.videoId).filter(Boolean);
  const { items, skipped } = buildItems(entries, await fetchVideoDetails(videoIds, apiKey));
  console.log(`${entries.length} isim, ${items.length} video`);
  skipped.forEach(text => console.warn(`  Oynatılamıyor, atlandı: ${text}`));

  if (process.argv.includes('--dry-run')) {
    console.log('Dry run: dosyaya yazılmadı.');
    return;
  }
  const output = { guncelleme: new Date().toISOString().slice(0, 10), seriler: { [SERIES_KEY]: { baslik: 'Esmaül Hüsna', items } } };
  fs.writeFileSync(OUTPUT_FILE, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  console.log(`Yazıldı: ${path.relative(process.cwd(), OUTPUT_FILE)}`);
}

if (require.main === module) {
  main().catch(error => {
    console.error('Beklenmeyen hata:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { buildItems, groupByVideo };
