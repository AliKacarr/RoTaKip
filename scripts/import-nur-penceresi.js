'use strict';

// Tefekkür › İzle › Nur Penceresi: sorularlarisale.com'daki ders videolarını kategorileriyle MongoDB'ye yazar.
// Videolar YouTube'dadır; siteden yalnız başlık, tarih, YouTube kimliği ve kategoriler alınır.
//
//   node scripts/import-nur-penceresi.js                                  # Sözler'in eksik videoları (kaldığı yerden devam eder)
//   node scripts/import-nur-penceresi.js --kategori=risale-i-nura-gore/mektubat
//   node scripts/import-nur-penceresi.js --tumu                           # bütün kitaplar, Bizden, hocalar ve konular
//   node scripts/import-nur-penceresi.js --limit=50                       # en çok 50 yeni video (--tumu ile: kategori başına)
//   node scripts/import-nur-penceresi.js --yenile                         # kayıtlı videoları da yeniden okur
//   node scripts/import-nur-penceresi.js --tumu --bekleme=5               # istekler arası 5 sn (yalnız site sahibinin izniyle)
//   node scripts/import-nur-penceresi.js --dry-run --limit=3              # yalnız rapor verir, veritabanına yazmaz
//
// Gerekli ortam değişkenleri: MONGO_URI, DB_NAME, YOUTUBE_API_KEY (.env). Site robots.txt'te istekler arasında 10 saniye
// ister; sayfalar bu yüzden tek tek okunur. Videolar geldikçe yazılır, betik yarıda kesilirse yeniden çalıştırmak yeter.
// Bazı videolar YouTube'da değil Google Drive'dadır; uygulama onları oynatmaz, kimlikleri `driveId` olarak saklanır.
// Oynatılamayan videolar da `aktif: false` ile kaydedilir ki her çalıştırmada yeniden okunmasın.

require('dotenv').config();

const { MongoClient } = require('mongodb');
const { parseIsoDurationSeconds } = require('../src/server/shared/youtube-links');
const { NUR_CATEGORY_COLLECTION, NUR_VIDEO_COLLECTION } = require('../src/server/modules/inspiration/nur-penceresi.service');
const { fetchVideoDetails } = require('./import-kuran-videolari');

const SITE = 'https://sorularlarisale.com';
const DEFAULT_CATEGORY = 'risale-i-nura-gore/sozler';
const USER_AGENT = 'Mozilla/5.0 (compatible; video-list-importer/1.0)';
const PAUSE_MS = 10 * 1000;
// Site sahibi Aralık 2026'da iki cihazın yükü kadar isteğe izin verdi; `--bekleme` bunun altına inemez.
const MIN_PAUSE_MS = 5 * 1000;
// Site "yavaşla" ya da "yasak" derse izinli hız bırakılır, robots.txt'teki süreye dönülür.
const SLOW_DOWN_STATUSES = new Set([403, 429, 503]);
const REQUEST_TIMEOUT_MS = 30 * 1000;
const RETRY_DELAYS_MS = [30 * 1000, 120 * 1000];
const WRITE_BATCH = 10;
const PLAYABLE_PRIVACY = new Set(['public', 'unlisted']);

// Site yolu → kategori türü. Konularda yol bir kez yinelenebiliyor (/konulara-gore/konulara-gore/namaz).
const CATEGORY_ROOTS = [
  [/^\/risale-i-nura-gore\//, 'kitap'],
  [/^\/konulara-gore\/(?:konulara-gore\/)?/, 'konu'],
  [/^\/goruntulu-ve-sesli-dersler\/sahislara-gore\//, 'hoca'],
  [/^\/goruntulu-ve-sesli-dersler\/bizden-videolar\//, 'bizden']
];

// Bütün kitap, konu, hoca ve başlık adlarının listelendiği sayfalar. Video sayfası çoğu kez yalnız alt başlığın adını
// verir (hocanın ders dizisi), üst kategorinin adı buradan gelir.
const INDEX_PAGES = [
  'risale-i-nura-gore',
  'konulara-gore',
  'goruntulu-ve-sesli-dersler/bizden-videolar',
  'goruntulu-ve-sesli-dersler/sahislara-gore'
];

const NAMED_ENTITIES = { amp: '&', quot: '"', apos: '\'', lt: '<', gt: '>', nbsp: ' ' };

function decodeHtml(value) {
  return String(value || '')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (match, decimal, hex, name) => {
      if (decimal) return String.fromCodePoint(Number(decimal));
      if (hex) return String.fromCodePoint(parseInt(hex, 16));
      return NAMED_ENTITIES[name.toLowerCase()] ?? match;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

// "/risale-i-nura-gore/sozler/birinci-soz" → "kitap.sozler.birinci-soz"; kategori değilse boş.
function categoryKey(href) {
  const path = String(href || '').replace(/[?#].*$/, '');
  for (const [root, type] of CATEGORY_ROOTS) {
    if (!root.test(path)) continue;
    const parts = path.replace(root, '').split('/').filter(Boolean);
    if (parts.length === 0 || !parts.every(part => /^[a-z0-9-]+$/.test(part))) return '';
    return [type, ...parts].join('.');
  }
  return '';
}

// "kitap.sozler.birinci-soz" → kendisi ve üst kategorisi "kitap.sozler".
function withParents(key) {
  const parts = key.split('.');
  return parts.slice(1).map((_part, index) => parts.slice(0, index + 2).join('.'));
}

function categoryLinks(html) {
  return Array.from(html.matchAll(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g))
    .map(([, href, text]) => ({ anahtar: categoryKey(href), ad: decodeHtml(text), yol: href.replace(/^\/|[?#].*$/g, '') }))
    .filter(category => category.anahtar && category.ad);
}

// Kategori sayfası: içindeki videoların kısa adları, alt kategorileri (sitedeki sırayla) ve son sayfanın numarası.
function parseListPage(html, categoryPath) {
  const slugs = new Set(Array.from(html.matchAll(/<h3 class="field-content"><a href="\/video\/([^"?#]+)"/g), match => match[1]));
  const parent = categoryKey(`/${categoryPath}`);
  const subcategories = new Map(categoryLinks(html)
    .filter(({ anahtar }) => anahtar.startsWith(`${parent}.`))
    .map(category => [category.anahtar, category]));
  const pages = Array.from(html.matchAll(/[?&]page=(\d+)/g), match => Number(match[1]));
  return { slugs: [...slugs], subcategories: [...subcategories.values()], lastPage: Math.max(0, ...pages) };
}

// Bir kategorinin üstleri, en üstten başlayarak: { anahtar, yol }. Adları ve sıraları bu sayfalardan okunur.
function parentPages({ anahtar, yol }) {
  const parents = [];
  for (let key = anahtar, path = yol; key.split('.').length > 2;) {
    key = key.slice(0, key.lastIndexOf('.'));
    path = path.slice(0, path.lastIndexOf('/'));
    parents.unshift({ anahtar: key, yol: path });
  }
  return parents;
}

// Video sayfası. "Tarih: 21.12.2026 - 11:28" Türkiye saatidir.
function parseVideoPage(html) {
  const article = html.slice(Math.max(0, html.indexOf('<article')), html.indexOf('</article>') + 1 || undefined);
  const date = article.match(/Tarih:\s*(\d{2})\.(\d{2})\.(\d{4})\s*-\s*(\d{2}):(\d{2})/);
  const footer = article.slice(Math.max(0, article.indexOf('Kategorileri:')));
  return {
    baslik: decodeHtml(article.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1]),
    videoId: article.match(/youtube(?:-nocookie)?\.com\/embed\/([\w-]{11})/)?.[1] || '',
    driveId: article.match(/drive\.google\.com\/file\/d\/([\w-]+)/)?.[1] || '',
    tarih: date ? new Date(`${date[3]}-${date[2]}-${date[1]}T${date[4]}:${date[5]}:00+03:00`) : null,
    kategoriler: article.includes('Kategorileri:') ? categoryLinks(footer) : []
  };
}

// Sayfa + YouTube ayrıntısı → veritabanı kaydı.
function buildDocument(slug, page, video) {
  const sureSaniye = parseIsoDurationSeconds(video?.contentDetails?.duration) || 0;
  let neden = '';
  if (!page.baslik) neden = 'başlık yok';
  else if (!page.videoId) neden = page.driveId ? 'Google Drive videosu' : 'YouTube videosu yok';
  else if (!video) neden = 'YouTube\'dan kaldırılmış';
  else if (video.status?.embeddable !== true || !PLAYABLE_PRIVACY.has(video.status?.privacyStatus)) neden = 'gömmeye kapalı';
  else if (!sureSaniye) neden = 'süresi yok';
  return {
    _id: slug,
    videoId: page.videoId,
    baslik: page.baslik,
    tarih: page.tarih,
    sureSaniye,
    kategoriler: [...new Set(page.kategoriler.flatMap(({ anahtar }) => withParents(anahtar)))],
    aktif: neden === '',
    ...(neden ? { neden } : {}),
    ...(page.driveId ? { driveId: page.driveId } : {})
  };
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Siteye giden bütün istekler buradan geçer; önceki isteğin üstünden `pauseMs` geçmeden yenisi yapılmaz.
function createFetcher({ pauseMs = PAUSE_MS } = {}) {
  let pause = Math.max(MIN_PAUSE_MS, pauseMs);
  let lastAt = 0;
  return async function fetchPage(path, { binary = false } = {}) {
    for (let attempt = 0; ; attempt += 1) {
      await sleep(Math.max(0, lastAt + pause - Date.now()));
      lastAt = Date.now();
      try {
        const response = await fetch(`${SITE}/${path}`, {
          headers: { 'User-Agent': USER_AGENT, Accept: binary ? 'image/*' : 'text/html' },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
        });
        if (response.status === 404) return '';
        if (SLOW_DOWN_STATUSES.has(response.status)) pause = Math.max(pause, PAUSE_MS);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return binary ? Buffer.from(await response.arrayBuffer()) : await response.text();
      } catch (error) {
        if (attempt >= RETRY_DELAYS_MS.length) throw error;
        console.warn(`  ${path} okunamadı (${error.cause?.code || error.message}); ${RETRY_DELAYS_MS[attempt] / 1000} sn sonra yeniden denenecek`);
        await sleep(RETRY_DELAYS_MS[attempt]);
      }
    }
  };
}

function parseArgs(argv) {
  const value = name => argv.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3) || '';
  return {
    category: value('kategori').replace(/^\/|\/$/g, '') || DEFAULT_CATEGORY,
    limit: Number(value('limit')) || Infinity,
    pauseMs: Number(value('bekleme')) * 1000 || PAUSE_MS,
    all: argv.includes('--tumu'),
    refresh: argv.includes('--yenile'),
    dryRun: argv.includes('--dry-run')
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const { MONGO_URI, DB_NAME, YOUTUBE_API_KEY } = process.env;
  if (!MONGO_URI || !DB_NAME) throw new Error('MONGO_URI ve DB_NAME tanımlı olmalı (.env)');
  if (!YOUTUBE_API_KEY) throw new Error('YOUTUBE_API_KEY tanımlı değil (.env)');

  const client = new MongoClient(MONGO_URI);
  await client.connect();
  const videos = client.db(DB_NAME).collection(NUR_VIDEO_COLLECTION);
  const categories = client.db(DB_NAME).collection(NUR_CATEGORY_COLLECTION);
  const fetchPage = createFetcher({ pauseMs: options.pauseMs });
  const known = new Set(options.refresh ? [] : (await videos.find({}, { projection: { _id: 1 } }).toArray()).map(({ _id }) => _id));
  // Alt başlıklarının adı ve sırası okunmuş kategoriler.
  const opened = new Set(options.refresh ? [] : (await categories.find({ sira: { $exists: true } }, { projection: { _id: 1 } }).toArray())
    .map(({ _id }) => _id.slice(0, _id.lastIndexOf('.'))));
  const totals = { saved: 0, inactive: 0, failed: 0 };
  let pending = [];

  // `sira` yalnız sitedeki sırası bilinen alt kategorilere (Birinci Söz, İkinci Söz…) yazılır.
  async function saveCategories(list, { ordered = false } = {}) {
    if (options.dryRun || list.length === 0) return;
    await categories.bulkWrite(list.map(({ anahtar, ad }, index) => ({
      updateOne: { filter: { _id: anahtar }, update: { $set: { ad, ...(ordered ? { sira: index + 1 } : {}) } }, upsert: true }
    })));
  }

  async function flush() {
    if (pending.length === 0) return;
    const batch = pending;
    pending = [];
    const details = await fetchVideoDetails(batch.map(({ page }) => page.videoId).filter(Boolean), YOUTUBE_API_KEY);
    const documents = batch.map(({ slug, page }) => buildDocument(slug, page, details.get(page.videoId)));
    documents.filter(({ aktif }) => !aktif).forEach(({ _id, neden }) => console.warn(`  Gösterilmeyecek: ${_id} (${neden})`));
    totals.saved += documents.length;
    totals.inactive += documents.filter(({ aktif }) => !aktif).length;
    if (options.dryRun) {
      console.log(JSON.stringify(documents, null, 1));
      return;
    }
    await videos.bulkWrite(documents.map(document => ({ replaceOne: { filter: { _id: document._id }, replacement: document, upsert: true } })));
    const names = new Map(batch.flatMap(({ page }) => page.kategoriler).map(category => [category.anahtar, category]));
    await saveCategories([...names.values()]);
  }

  async function saveSubcategories(anahtar, list) {
    opened.add(anahtar);
    await saveCategories(list.subcategories, { ordered: true });
  }

  // Video sayfası yalnız en alttaki başlığı verir ("Birinci Söz"); aradakilerin adı ve sırası kendi üst sayfalarındadır.
  async function openParents(list) {
    for (const { anahtar, yol } of list.flatMap(parentPages)) {
      if (!opened.has(anahtar)) await saveSubcategories(anahtar, parseListPage(await fetchPage(yol), yol));
    }
  }

  async function importCategory(category) {
    let lastPage = 0;
    let count = 0;
    for (let number = 0; number <= lastPage && count < options.limit; number += 1) {
      const list = parseListPage(await fetchPage(`${category}${number ? `?page=${number}` : ''}`), category);
      if (number === 0) {
        lastPage = list.lastPage;
        await saveSubcategories(categoryKey(`/${category}`), list);
      }
      const missing = list.slugs.filter(slug => !known.has(slug));
      console.log(`${category} sayfa ${number + 1}/${lastPage + 1}: ${list.slugs.length} video, ${missing.length} yeni`);
      for (const slug of missing) {
        if (count >= options.limit) break;
        count += 1;
        known.add(slug);
        try {
          const page = parseVideoPage(await fetchPage(`video/${slug}`));
          await openParents(page.kategoriler);
          pending.push({ slug, page });
        } catch (error) {
          totals.failed += 1;
          console.error(`  ${slug}: alınamadı (${error.message})`);
        }
        if (pending.length >= WRITE_BATCH) {
          await flush();
          console.log(`  ${totals.saved} video işlendi`);
        }
      }
    }
    await flush();
  }

  try {
    const topLevel = new Map();
    for (const path of INDEX_PAGES) {
      const names = new Map(categoryLinks(await fetchPage(path)).map(category => [category.anahtar, category]));
      await saveCategories([...names.values()]);
      names.forEach(category => topLevel.set(category.anahtar, category.yol));
    }
    for (const category of options.all ? topLevel.values() : [options.category]) {
      try {
        await importCategory(category);
      } catch (error) {
        // Tek kategoride sorun olursa ötekiler sürer.
        if (!options.all) throw error;
        totals.failed += 1;
        console.error(`${category}: yarıda kaldı (${error.message})`);
      }
    }
    console.log(`Bitti: ${totals.saved} video (${totals.inactive} gösterilmeyecek, ${totals.failed} alınamadı)${options.dryRun ? ', dry-run: yazılmadı' : ''}`);
    if (totals.failed) process.exitCode = 1;
  } finally {
    await client.close();
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error('Nur Penceresi aktarılamadı:', error);
    process.exitCode = 1;
  });
}

module.exports = { buildDocument, categoryKey, categoryLinks, createFetcher, decodeHtml, parentPages, parseListPage, parseVideoPage, withParents };
