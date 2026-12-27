'use strict';

// Tefekkür › İzle › Yaratılış Mucizeleri'nin (`?bolum=belgesel`) videolarını hazırlar.
//
//   node scripts/import-belgeseller.js            # YouTube'dan süreleri ve kapak renklerini okur, public/belgeseller.json yazar
//   node scripts/import-belgeseller.js --dry-run  # yalnız rapor verir, dosyaya yazmaz
//
// Gerekli ortam değişkeni: YOUTUBE_API_KEY (.env). Gruplar, başlıklar ve konular scripts/data/belgesel-gruplari.js
// dosyasında elle yazılıdır; script oynatılamayanı atlar, kaynak oynatma listelerine sonradan eklenen videoları bildirir.
// Yeni grup eklemek için: o dosyaya bir kayıt, istemcide `ns.SECTIONS.belgesel`in `gruplar` ve `basliklar`ına, sunucudaki
// `TEFEKKUR_DOCUMENTARIES` izin listesine ve yönetici etiketlerine (site-activity-admin.js) anahtar.

require('dotenv').config({ quiet: true });

const fs = require('fs');
const path = require('path');

const { parseIsoDurationSeconds } = require('../src/server/shared/youtube-links');
const { BELGESEL_GRUPLARI } = require('./data/belgesel-gruplari');
const { fetchCoverColor } = require('./cover-color');
const { fetchPlaylistItems, fetchVideoDetails } = require('./import-kuran-videolari');

const OUTPUT_FILE = path.join(__dirname, '..', 'public', 'belgeseller.json');
const VARSAYILAN_KANAL = 'TRT Belgesel';
const PLAYABLE_PRIVACY = new Set(['public', 'unlisted']);

function isBlockedInTurkey(video) {
  const { allowed, blocked } = video.contentDetails?.regionRestriction || {};
  return Array.isArray(allowed) ? !allowed.includes('TR') : Boolean(blocked?.includes('TR'));
}

function isPlayable(video) {
  return Boolean(video)
    && video.status?.embeddable === true
    && PLAYABLE_PRIVACY.has(video.status?.privacyStatus)
    && !isBlockedInTurkey(video)
    && parseIsoDurationSeconds(video.contentDetails?.duration) > 0;
}

// Grup tanımı + video ayrıntıları → sayfadaki videolar. `etiket` satırda "3. Bölüm" yerine yazar: belgeselin adı ya da
// "3. Video". Oynatılamayan atlanır, numaralar kesintisiz sürer.
function buildGroup(group, details) {
  const items = [];
  const skipped = [];
  Object.entries(group.videolar).forEach(([videoId, { baslik, konu = '', belgesel }]) => {
    const video = details.get(videoId);
    if (!isPlayable(video)) {
      skipped.push(`${baslik} (${videoId})`);
      return;
    }
    const no = items.length + 1;
    const sureSaniye = parseIsoDurationSeconds(video.contentDetails.duration);
    items.push({ no, videoId, baslik, konu, sureSaniye, etiket: belgesel || `${no}. Video` });
  });
  // Kapak videosu kaldırılmışsa ilk videonun resmine dönülür.
  const kapak = items.some(item => item.videoId === group.kapak) ? { kapak: group.kapak } : {};
  return { built: { baslik: group.baslik, kanalAdi: group.kanal || VARSAYILAN_KANAL, ...kapak, items }, skipped };
}

// Kaynak listelerde olup tanımda ne alınmış ne de hariç tutulmuş videolar.
function findUnreviewed(group, playlistItems) {
  const known = new Set([...Object.keys(group.videolar), ...Object.keys(group.haric || {})]);
  return playlistItems.filter(item => item.contentDetails?.videoId && !known.has(item.contentDetails.videoId));
}

// `renk`: kartın arkasındaki katların rengi (kapaktan). Kapak okunamazsa yazılmaz, kart nötr renkte kalır.
async function addCoverColor(built) {
  const videoId = built.kapak || built.items[0]?.videoId;
  if (!videoId) return built;
  try {
    const { items, ...head } = built;
    return { ...head, renk: await fetchCoverColor(videoId), items };
  } catch (error) {
    console.warn(`  ${built.baslik}: ${error.message}`);
    return built;
  }
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) throw new Error('YOUTUBE_API_KEY tanımlı değil (.env).');

  const videoIds = BELGESEL_GRUPLARI.flatMap(group => Object.keys(group.videolar));
  const [details, sources] = await Promise.all([
    fetchVideoDetails(videoIds, apiKey),
    Promise.all(BELGESEL_GRUPLARI.map(async group => (
      (await Promise.all(group.listeler.map(id => fetchPlaylistItems(id, apiKey)))).flat()
    )))
  ]);

  const seriler = {};
  BELGESEL_GRUPLARI.forEach((group, index) => {
    const { built, skipped } = buildGroup(group, details);
    seriler[`belgesel-${group.key}`] = built;
    console.log(`${group.baslik}: ${built.items.length} video`);
    skipped.forEach(text => console.warn(`  Oynatılamıyor, atlandı: ${text}`));
    findUnreviewed(group, sources[index]).forEach(item => {
      console.warn(`  Listede yeni video: ${item.snippet?.title} (${item.contentDetails.videoId})`);
    });
  });
  console.log(`Toplam: ${Object.values(seriler).reduce((total, { items }) => total + items.length, 0)} video`);

  await Promise.all(Object.entries(seriler).map(async ([key, built]) => {
    seriler[key] = await addCoverColor(built);
  }));

  if (dryRun) {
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

module.exports = { buildGroup, findUnreviewed, isPlayable };
