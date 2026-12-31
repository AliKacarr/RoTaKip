'use strict';

// Tefekkür > Kur'an-ı Kerim bölümünün video listelerini (114 sure, 30 cüz; her biri için birden çok okuyucu)
// YouTube oynatma listelerinden hazırlar.
//
//   node scripts/import-kuran-videolari.js            # oynatma listelerini okur, public/kuran-videolari.json yazar
//   node scripts/import-kuran-videolari.js --dry-run  # yalnız rapor verir, dosyaya yazmaz
//
// Gerekli ortam değişkeni: YOUTUBE_API_KEY (.env). Liste sabit olduğundan veritabanı kullanılmaz; çıktı
// statik dosya olarak sunulur ve istemci `/kuran-videolari.json` adresinden okur.

require('dotenv').config();

const fs = require('fs');
const path = require('path');

const { parseIsoDurationSeconds } = require('../src/server/shared/youtube-links');

const OUTPUT_FILE = path.join(__dirname, '..', 'public', 'kuran-videolari.json');
const PLAYLIST_ITEMS_URL = 'https://www.googleapis.com/youtube/v3/playlistItems';
const VIDEOS_URL = 'https://www.googleapis.com/youtube/v3/videos';
const BATCH_SIZE = 50;
const PLAYABLE_PRIVACY = new Set(['public', 'unlisted']);

// `tur` istemcideki `?mod=` değeridir (sure | cuz). Bir türün ilk listesi varsayılandır (anahtarı türün adıdır,
// ör. `sure`); diğer okuyucular `<tur>-<okuyucu>` anahtarıyla eklenir (istemci bu biçimi tanır). Her liste
// türünün tam sayısını (114 sure / 30 cüz) içermelidir; video sırası sure / cüz numarasıdır.
const LISTS = Object.freeze([
  { key: 'sure', tur: 'sure', okuyucu: 'Diyanet Dijital', playlistId: 'PLbxwMdSNkTas619kRJo6H8OY0Y8GBAS5h', expected: 114 },
  { key: 'sure-muaiqly', tur: 'sure', okuyucu: 'Mahir al-Muaiqly', playlistId: 'PLt-MgciaKllK4r9glWhge4HuNuQC6JykW', expected: 114 },
  { key: 'sure-alafasy', tur: 'sure', okuyucu: 'Mishary Alafasy', playlistId: 'PLoqNzfHlA__knCeUoKUHjQfZpUL6mj64w', expected: 114 },
  { key: 'sure-dosari', tur: 'sure', okuyucu: 'Yasser al-Dosari', playlistId: 'PLbLY1NdYG3QxONeSVCZo_aejD-sVmvDqp', expected: 114 },
  { key: 'sure-qatami', tur: 'sure', okuyucu: 'Nasser al-Qatami', playlistId: 'PL7bcRH59hL6SwVmyq-l04_xFxSErNtQBT', expected: 114 },
  { key: 'cuz', tur: 'cuz', okuyucu: 'Diyanet Dijital', playlistId: 'PLtApkPE49w-vlMOD7acczvQ27V_sarxxh', expected: 30 },
  { key: 'cuz-ishak-danis', tur: 'cuz', okuyucu: 'İshak Danış', playlistId: 'PLVfxeZ0ETNT-78RT79rpkphZKaPBd2BAs', expected: 30 },
  { key: 'cuz-kerim-ozturk', tur: 'cuz', okuyucu: 'Kerim Öztürk', playlistId: 'PLLLoey-OufCCQn3adCFPr43aeLk26YlwI', expected: 30 },
  { key: 'cuz-ali-turan', tur: 'cuz', okuyucu: 'Ali Turan', playlistId: 'PL20NShNnMarNVSn7OmOV0xwBde6JqVTJ4', expected: 30 }
]);
const TUR_BASLIK = Object.freeze({ sure: 'Sureler', cuz: 'Cüzler' });

// "FÂTİHA SURESİ" → "Fâtiha Suresi", "ÂL-İ İMRÂN SURESİ" → "Âl-i İmrân Suresi" (Türkçe büyük/küçük harf).
function toTitleCaseTr(text) {
  return String(text || '')
    .trim()
    .toLocaleLowerCase('tr')
    .split(/\s+/)
    .map(word => word.charAt(0).toLocaleUpperCase('tr') + word.slice(1))
    .join(' ');
}

// Oynatma listesindeki başlığı sade bir ada çevirir. Cüz başlıkları "12. Cüz" olur (numara listedeki sıradır);
// sure başlıkları varsayılan okuyucunun listesindeki adlardır (`canonicalTitle`), yoksa videonun kendi başlığı.
function cleanTitle(tur, rawTitle, no, canonicalTitle) {
  if (tur === 'cuz') return `${no}. Cüz`;
  return canonicalTitle || toTitleCaseTr(rawTitle);
}

// Başlığın başındaki numara ("1.Fatiha", "001 Surah", "12. Cüz") listedeki sıradan farklıysa liste karışık demektir.
function leadingNumber(rawTitle) {
  const match = /^\s*0*(\d{1,3})(?=\D|$)/.exec(rawTitle || '');
  return match ? Number(match[1]) : 0;
}

// "Âl-i İmrân Suresi" ve "Ali İmran Suresi" → "aliimransuresi": yazım farkları karşılaştırmayı etkilemez.
function foldName(text) {
  return String(text || '')
    .toLocaleLowerCase('tr')
    .normalize('NFD')
    .replace(/ı/g, 'i')
    .replace(/[^a-z]/g, '');
}

// Numarasız Türkçe başlığın ("Haşr Suresi - Nasser al Qatami") sure numarası, varsayılan listedeki adlardan bulunur; yoksa 0.
function numberFromName(rawTitle, numbersByName) {
  const parts = String(rawTitle || '').split(/\||\s-\s|\s{2,}/);
  return parts.map(part => numbersByName.get(foldName(part))).find(Boolean) || 0;
}

function isPermutation(numbers) {
  return numbers.every(number => number >= 1 && number <= numbers.length) && new Set(numbers).size === numbers.length;
}

// Her videonun sure / cüz numarası: başlıkların hepsi 1..n arasında birer numara ya da bilinen birer sure adı
// (`canonicalTitles`: numara → ad) taşıyorsa (liste yanlış sırada olsa bile) o numaralar, aksi hâlde listedeki
// sıra kullanılır. Dönen `reordered` sıranın başlıktan düzeltildiği video sayısıdır; `confusing` başlıkta numara
// olup sıraya uymayan ama düzeltilemeyen listeyi belirtir.
function assignNumbers(titles, canonicalTitles = null) {
  const leading = titles.map(leadingNumber);
  const numbersByName = new Map([...(canonicalTitles || [])].map(([no, name]) => [foldName(name), no]));
  const fromTitles = [leading, titles.map(title => numberFromName(title, numbersByName))].find(isPermutation);
  if (fromTitles) {
    return { numbers: fromTitles, reordered: fromTitles.filter((number, index) => number !== index + 1).length, confusing: false };
  }
  const numbers = titles.map((_title, index) => index + 1);
  return { numbers, reordered: 0, confusing: leading.some((number, index) => number && number !== index + 1) };
}

async function getJson(url, apiKey) {
  const response = await fetch(url, { headers: { 'x-goog-api-key': apiKey } });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`YouTube API ${response.status}: ${body.slice(0, 300)}`);
  }
  return response.json();
}

async function fetchPlaylistItems(playlistId, apiKey) {
  const items = [];
  let pageToken = '';
  do {
    const url = new URL(PLAYLIST_ITEMS_URL);
    url.searchParams.set('part', 'snippet,contentDetails');
    url.searchParams.set('playlistId', playlistId);
    url.searchParams.set('maxResults', String(BATCH_SIZE));
    if (pageToken) url.searchParams.set('pageToken', pageToken);
    const data = await getJson(url, apiKey);
    items.push(...(Array.isArray(data.items) ? data.items : []));
    pageToken = data.nextPageToken || '';
  } while (pageToken);
  return items.sort((a, b) => (a.snippet?.position ?? 0) - (b.snippet?.position ?? 0));
}

async function fetchVideoDetails(videoIds, apiKey) {
  const details = new Map();
  for (let index = 0; index < videoIds.length; index += BATCH_SIZE) {
    const url = new URL(VIDEOS_URL);
    url.searchParams.set('part', 'snippet,contentDetails,status');
    url.searchParams.set('id', videoIds.slice(index, index + BATCH_SIZE).join(','));
    url.searchParams.set('maxResults', String(BATCH_SIZE));
    const data = await getJson(url, apiKey);
    (Array.isArray(data.items) ? data.items : []).forEach(item => details.set(item.id, item));
  }
  return details;
}

async function buildList(list, apiKey, canonicalTitles) {
  const playlistItems = await fetchPlaylistItems(list.playlistId, apiKey);
  const videoIds = playlistItems.map(item => item.contentDetails?.videoId).filter(Boolean);
  const details = await fetchVideoDetails(videoIds, apiKey);
  const { numbers, reordered, confusing } = assignNumbers(playlistItems.map(entry => entry.snippet?.title), canonicalTitles);
  const items = [];
  const skipped = [];
  playlistItems.forEach((entry, index) => {
    const videoId = entry.contentDetails?.videoId;
    const video = details.get(videoId);
    const no = numbers[index];
    const rawTitle = entry.snippet?.title;
    const sureSaniye = parseIsoDurationSeconds(video?.contentDetails?.duration);
    const playable = video
      && video.status?.embeddable === true
      && PLAYABLE_PRIVACY.has(video.status?.privacyStatus)
      && sureSaniye > 0;
    if (!playable) {
      skipped.push(`${no}. ${rawTitle || videoId}`);
      return;
    }
    items.push({ no, videoId, baslik: cleanTitle(list.tur, rawTitle, no, canonicalTitles?.get(no)), sureSaniye });
  });
  items.sort((a, b) => a.no - b.no);
  // Bazı kanallar adını süslü Unicode harfleriyle yazar ("𝗞𝗨𝗥𝗔𝗡"); NFKC bunları düz harfe çevirir.
  const kanalAdi = String(playlistItems[0]?.snippet?.videoOwnerChannelTitle || playlistItems[0]?.snippet?.channelTitle || '').normalize('NFKC').trim();
  const built = { tur: list.tur, baslik: TUR_BASLIK[list.tur], okuyucu: list.okuyucu, kanalAdi, oynatmaListesi: list.playlistId, items };
  return { list: built, skipped, reordered, confusing };
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) throw new Error('YOUTUBE_API_KEY tanımlı değil (.env).');

  const listeler = {};
  // Sure adları, varsayılan (ilk) sure listesinden alınır; diğer okuyucuların başlıkları uzun ve düzensizdir.
  let sureTitles = null;
  for (const list of LISTS) {
    const { list: built, skipped, reordered, confusing } = await buildList(list, apiKey, list.tur === 'sure' ? sureTitles : null);
    listeler[list.key] = built;
    if (list.key === 'sure') sureTitles = new Map(built.items.map(item => [item.no, item.baslik]));
    console.log(`${list.key}: ${built.items.length}/${list.expected} video (${built.okuyucu} · ${built.kanalAdi})`);
    skipped.forEach(text => console.warn(`  Oynatılamıyor, atlandı: ${text}`));
    if (reordered > 0) console.log(`  ${reordered} video listede yanlış sırada; başlıktaki numaraya ya da sure adına göre düzeltildi.`);
    if (confusing) console.warn('  Uyarı: başlıklardaki numaralar listedeki sırayla uyuşmuyor ve düzeltilemedi.');
    if (built.items.length !== list.expected) console.warn(`  Uyarı: ${list.expected} video bekleniyordu.`);
  }

  if (dryRun) {
    console.log('Dry run: dosyaya yazılmadı.');
    return;
  }
  const output = { guncelleme: new Date().toISOString().slice(0, 10), listeler };
  fs.writeFileSync(OUTPUT_FILE, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  console.log(`Yazıldı: ${path.relative(process.cwd(), OUTPUT_FILE)}`);
}

if (require.main === module) {
  main().catch(error => {
    console.error('Beklenmeyen hata:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { assignNumbers, cleanTitle, fetchPlaylistItems, fetchVideoDetails, leadingNumber, toTitleCaseTr };
