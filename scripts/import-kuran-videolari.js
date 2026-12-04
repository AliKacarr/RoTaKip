'use strict';

// Tefekkür > Kur'an-ı Kerim bölümünün video listesini (114 sure, 30 cüz) YouTube oynatma listelerinden hazırlar.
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

// Liste anahtarları istemcideki `?mod=` değerleriyle aynıdır.
const LISTS = Object.freeze([
  { key: 'sure', baslik: 'Sureler', playlistId: 'PLbxwMdSNkTas619kRJo6H8OY0Y8GBAS5h', expected: 114 },
  { key: 'cuz', baslik: 'Cüzler', playlistId: 'PLtApkPE49w-vlMOD7acczvQ27V_sarxxh', expected: 30 }
]);

// "FÂTİHA SURESİ" → "Fâtiha Suresi", "ÂL-İ İMRÂN SURESİ" → "Âl-i İmrân Suresi" (Türkçe büyük/küçük harf).
function toTitleCaseTr(text) {
  return String(text || '')
    .trim()
    .toLocaleLowerCase('tr')
    .split(/\s+/)
    .map(word => word.charAt(0).toLocaleUpperCase('tr') + word.slice(1))
    .join(' ');
}

// Oynatma listesindeki başlığı sade bir ada çevirir; cüz başlıkları "12. Cüz" biçimine indirgenir.
function cleanTitle(listKey, rawTitle, no) {
  if (listKey === 'cuz') {
    const match = /(\d{1,2})\.\s*Cüz/i.exec(rawTitle || '');
    return `${match ? Number(match[1]) : no}. Cüz`;
  }
  return toTitleCaseTr(rawTitle);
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

async function buildList(list, apiKey) {
  const playlistItems = await fetchPlaylistItems(list.playlistId, apiKey);
  const videoIds = playlistItems.map(item => item.contentDetails?.videoId).filter(Boolean);
  const details = await fetchVideoDetails(videoIds, apiKey);
  const items = [];
  const skipped = [];
  playlistItems.forEach((entry, index) => {
    const videoId = entry.contentDetails?.videoId;
    const video = details.get(videoId);
    const no = index + 1;
    const sureSaniye = parseIsoDurationSeconds(video?.contentDetails?.duration);
    const playable = video
      && video.status?.embeddable === true
      && PLAYABLE_PRIVACY.has(video.status?.privacyStatus)
      && sureSaniye > 0;
    if (!playable) {
      skipped.push(`${no}. ${entry.snippet?.title || videoId}`);
      return;
    }
    items.push({ no, videoId, baslik: cleanTitle(list.key, entry.snippet?.title, no), sureSaniye });
  });
  const kanalAdi = String(playlistItems[0]?.snippet?.videoOwnerChannelTitle || playlistItems[0]?.snippet?.channelTitle || '').trim();
  return { list: { baslik: list.baslik, kanalAdi, oynatmaListesi: list.playlistId, items }, skipped };
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) throw new Error('YOUTUBE_API_KEY tanımlı değil (.env).');

  const listeler = {};
  for (const list of LISTS) {
    const { list: built, skipped } = await buildList(list, apiKey);
    listeler[list.key] = built;
    console.log(`${list.baslik}: ${built.items.length}/${list.expected} video (${built.kanalAdi})`);
    skipped.forEach(text => console.warn(`  Oynatılamıyor, atlandı: ${text}`));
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

module.exports = { cleanTitle, toTitleCaseTr };
