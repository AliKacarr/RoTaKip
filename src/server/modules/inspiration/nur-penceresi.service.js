'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { foldText, searchTokens } = require('../../shared/text-search');
const { DIGER_KONULAR, KITAPLAR, KONU_GRUPLARI } = require('./nur-penceresi-kategorileri');

// Tefekkür › İzle › Nur Penceresi: sorularlarisale.com'daki ders videoları. Koleksiyonları scripts/import-nur-penceresi.js
// doldurur. Bütün liste (birkaç bin kısa kayıt) bellekte tutulur; süzme, sıralama ve arama orada yapılır.
//   Kategori anahtarı: `<tür>.<kategori>[.<alt başlık>…]` (kitap.sozler.birinci-soz, konu.sabir, hoca.halil-dulgar). Site
//   dört kademeye iner: bizden.soru-cevap.sorularla-sozler.birinci-soz. Alt başlıktaki video üstlerinin anahtarını da taşır.
const NUR_VIDEO_COLLECTION = 'nur_penceresi_videolari';
const NUR_CATEGORY_COLLECTION = 'nur_penceresi_kategorileri';
// Hoca resimleri (scripts/import-nur-hoca-resimleri.js); dosyası olmayan hocada istemci baş harfleri gösterir.
const LECTURER_PHOTO_DIR = path.join(__dirname, '../../../../public/images/nur-hocalar');
const LECTURER_PHOTO_URL = '/images/nur-hocalar';
const TURLER = Object.freeze(['kitap', 'konu', 'hoca', 'bizden']);
const CATEGORY_KEY_PATTERN = /^(?:kitap|konu|hoca|bizden)(?:\.[a-z0-9-]{1,80}){1,5}$/;
const DEFAULT_CACHE_TTL_MS = 10 * 60 * 1000;
const PAGE_SIZE = 30;
// Kaldığı videodan açılan liste o videoya kadar birden iner; daha derindeyse yalnız ilk sayfa gelir.
const MAX_REACH = 300;
const MAX_QUERY_LENGTH = 80;

const VIDEO_PROJECTION = { _id: 0, videoId: 1, baslik: 1, tarih: 1, sureSaniye: 1, kategoriler: 1 };
const ACTIVE_FILTER = { aktif: true, videoId: { $type: 'string', $ne: '' }, sureSaniye: { $gt: 0 } };

const compareTr = (left, right) => left.localeCompare(right, 'tr', { numeric: true });

function isNurCategoryKey(value) {
  return typeof value === 'string' && CATEGORY_KEY_PATTERN.test(value);
}

function typeOf(key) {
  return key.split('.')[0];
}

function isTopLevel(key) {
  return key.split('.').length === 2;
}

function parentOf(key) {
  return key.slice(0, key.lastIndexOf('.'));
}

// Bir üstten en üste: "bizden.a.b.c" → ['bizden.a', 'bizden.a.b'].
function ancestorsOf(key) {
  const parts = key.split('.');
  return parts.slice(2).map((_part, index) => parts.slice(0, index + 2).join('.'));
}

// "30.Söz, 1.Maksat, 10.Ders" → { seri: '30 soz 1 maksat', no: 10 }; numaralı ders değilse null.
function lessonOf(title) {
  const match = foldText(title).match(/^(.*\S) (\d{1,3}) ders\b/);
  return match ? { seri: match[1], no: Number(match[2]) } : null;
}

// En yeni üstte. Aynı serinin numaralı dersleri bir arada ve 1'den başlayarak durur; serinin yeri en yeni dersininkidir.
function orderVideos(videos) {
  const units = new Map();
  videos.forEach((video, index) => {
    const lesson = lessonOf(video.baslik);
    const hoca = video.kategoriler.find(key => typeOf(key) === 'hoca') || '';
    const unitKey = lesson ? `${lesson.seri}|${hoca}` : `#${index}`;
    if (!units.has(unitKey)) units.set(unitKey, { time: 0, videos: [] });
    const unit = units.get(unitKey);
    unit.time = Math.max(unit.time, video.time);
    unit.videos.push({ video, no: lesson?.no || 0 });
  });
  return [...units.values()]
    .sort((left, right) => right.time - left.time)
    .flatMap(unit => unit.videos.sort((left, right) => left.no - right.no || left.video.time - right.video.time))
    .map(({ video }) => video);
}

function readLecturerPhotos() {
  return fs.readdir(LECTURER_PHOTO_DIR).catch(() => []);
}

function createNurPenceresiService({ getCollection, listLecturerPhotos = readLecturerPhotos, now = Date.now, cacheTtlMs = DEFAULT_CACHE_TTL_MS }) {
  let cache = null;

  function nameOf(names, key) {
    const [type, slug, ...rest] = key.split('.');
    if (type === 'kitap' && rest.length === 0 && Object.hasOwn(KITAPLAR, slug)) return KITAPLAR[slug];
    const ad = names.get(key)?.ad || '';
    // Site unvanı sona yazar: "Burhan Sabaz (Dr.)" → "Dr. Burhan Sabaz".
    return type === 'hoca' ? ad.replace(/^(.+?)\s*\(([^)]+\.)\)$/, '$2 $1') : ad;
  }

  async function readCatalog() {
    const [videoCollection, categoryCollection] = await Promise.all([
      getCollection(NUR_VIDEO_COLLECTION),
      getCollection(NUR_CATEGORY_COLLECTION)
    ]);
    const [documents, categories, photos] = await Promise.all([
      videoCollection.find(ACTIVE_FILTER, { projection: VIDEO_PROJECTION }).toArray(),
      categoryCollection.find({}).toArray(),
      listLecturerPhotos()
    ]);
    const names = new Map(categories.map(({ _id, ad, sira }) => [_id, { ad, sira: Number(sira) || Infinity }]));
    // Sitede iki kez eklenmiş aynı video tek satırda, kategorileri birleştirilmiş olarak gösterilir.
    const byId = new Map();
    documents.forEach(document => {
      const kategoriler = (document.kategoriler || []).filter(key => isNurCategoryKey(key) && nameOf(names, key));
      const existing = byId.get(document.videoId);
      if (existing) {
        existing.kategoriler = [...new Set([...existing.kategoriler, ...kategoriler])];
        return;
      }
      byId.set(document.videoId, {
        videoId: document.videoId,
        baslik: document.baslik,
        sureSaniye: Number(document.sureSaniye) || 0,
        time: document.tarih ? new Date(document.tarih).getTime() : 0,
        kategoriler
      });
    });
    const videos = orderVideos([...byId.values()]);
    const counts = new Map();
    videos.forEach(video => {
      video.aranan = ` ${foldText([video.baslik, ...video.kategoriler.map(key => nameOf(names, key))].join(' '))}`;
      video.kategoriler.forEach(key => counts.set(key, (counts.get(key) || 0) + 1));
    });
    const childCounts = new Map();
    [...counts.keys()].filter(key => !isTopLevel(key))
      .forEach(key => childCounts.set(parentOf(key), (childCounts.get(parentOf(key)) || 0) + 1));
    return { videos, names, counts, childCounts, photos: new Set(photos) };
  }

  function loadCatalog() {
    if (cache && cache.expiresAt > now()) return cache.promise;
    const entry = { promise: readCatalog(), expiresAt: now() + cacheTtlMs };
    cache = entry;
    entry.promise.catch(() => {
      if (cache === entry) cache = null;
    });
    return entry.promise;
  }

  // `altSayi`: bölüm sayısı (yalnız bölümü varsa); istemci liste inerken o kadar kartın yerini ayırır.
  function category(catalog, key, count = catalog.counts.get(key)) {
    const altSayi = catalog.childCounts.get(key);
    return { anahtar: key, ad: nameOf(catalog.names, key), sayi: count, ...(altSayi ? { altSayi } : {}) };
  }

  function lecturer(catalog, key) {
    const file = `${key.split('.')[1]}.webp`;
    return { ...category(catalog, key), ...(catalog.photos.has(file) ? { resim: `${LECTURER_PHOTO_URL}/${file}` } : {}) };
  }

  // Yalnız videosu olan kategoriler listelenir.
  async function getNurOverview() {
    const catalog = await loadCatalog();
    const keys = [...catalog.counts.keys()];
    const topLevel = type => keys.filter(key => typeOf(key) === type && isTopLevel(key));
    const bookOrder = Object.keys(KITAPLAR);
    const bookIndex = key => {
      const index = bookOrder.indexOf(key.split('.')[1]);
      return index === -1 ? bookOrder.length : index;
    };
    // Çok videolu olan üstte; belirli bir hocası olmayan "Diğer" hep sondadır.
    const isOther = item => Number(item.anahtar.endsWith('.diger'));
    const byCount = (left, right) => isOther(left) - isOther(right) || right.sayi - left.sayi || compareTr(left.ad, right.ad);
    const kitaplar = topLevel('kitap')
      .sort((left, right) => bookIndex(left) - bookIndex(right))
      .map(key => category(catalog, key));
    const known = new Map(KONU_GRUPLARI.flatMap(({ ad, konular }) => konular.map(slug => [slug, ad])));
    const topics = topLevel('konu');
    const konular = KONU_GRUPLARI.map(({ ad }) => ({
      ad,
      konular: topics.filter(key => (known.get(key.split('.')[1]) || DIGER_KONULAR) === ad)
        .map(key => category(catalog, key))
        .sort((left, right) => compareTr(left.ad, right.ad))
    })).filter(group => group.konular.length > 0);
    return {
      toplam: catalog.videos.length,
      kitaplar,
      konular,
      hocalar: topLevel('hoca').map(key => lecturer(catalog, key)).sort(byCount),
      bizden: topLevel('bizden').map(key => category(catalog, key)).sort(byCount)
    };
  }

  // Kategorinin alt başlıkları; kendisi en alttaysa (Birinci Söz) boştur. Sitedeki sırayla gelir, sırası bilinmeyenler
  // sonda ada göre. Seçili süzgeçte videosu kalmayan başlık gelmez.
  function subcategories(catalog, key, suz) {
    const counts = new Map();
    catalog.videos.filter(video => !suz || video.kategoriler.includes(suz))
      .forEach(video => video.kategoriler.filter(other => parentOf(other) === key)
        .forEach(other => counts.set(other, (counts.get(other) || 0) + 1)));
    const order = other => catalog.names.get(other)?.sira ?? Infinity;
    return [...counts]
      .map(([other, count]) => category(catalog, other, count))
      .sort((left, right) => (order(left.anahtar) === order(right.anahtar)
        ? compareTr(left.ad, right.ad)
        : order(left.anahtar) - order(right.anahtar)));
  }

  // Bir kitabın bölümleri ve video sayıları (Kitaplık okuyucusundaki "İzle" bağlantıları).
  async function listNurSections(book) {
    return subcategories(await loadCatalog(), `kitap.${book}`, '');
  }

  // Videonun altında gösterilen etiketler: alt başlık varsa yalnız en alttaki, bir üstünün adıyla ("Sözler · Birinci Söz").
  function tagsOf(catalog, video) {
    return TURLER.flatMap(type => video.kategoriler
      .filter(key => typeOf(key) === type && !video.kategoriler.some(other => other.startsWith(`${key}.`)))
      .map(key => {
        const parent = ancestorsOf(key).map(other => nameOf(catalog.names, other)).filter(Boolean).pop();
        const ad = nameOf(catalog.names, key);
        return { anahtar: key, ad: parent ? `${parent} · ${ad}` : ad };
      }));
  }

  function toPublicVideo(catalog, video) {
    const hocalar = video.kategoriler.filter(key => typeOf(key) === 'hoca' && isTopLevel(key)).map(key => nameOf(catalog.names, key));
    return {
      videoId: video.videoId,
      baslik: video.baslik,
      sureSaniye: video.sureSaniye,
      hoca: hocalar.join(', '),
      etiketler: tagsOf(catalog, video)
    };
  }

  // Bir kategorinin (`kategori`) ya da aramanın (`ara`) videoları, sayfa sayfa. `suz` ikinci kategoridir: hocada kitap,
  // ötekilerde hoca. İlk sayfayla kategorinin adı, üstleri (`yol`), alt başlıkları (`altlar`) ve süzgecin seçenekleri
  // (`suzgecler`) de gelir. `video` verilirse ilk sayfa o videoya kadar uzar.
  // Geçersiz ya da boş istekte null döner.
  async function listNurVideos({ kategori = '', suz = '', ara = '', video = '', offset = 0 } = {}) {
    const query = String(ara || '').slice(0, MAX_QUERY_LENGTH);
    const tokens = searchTokens(query);
    if (kategori ? !isNurCategoryKey(kategori) : tokens.length === 0) return null;
    if (suz && !isNurCategoryKey(suz)) return null;
    const catalog = await loadCatalog();
    const base = catalog.videos.filter(item => (!kategori || item.kategoriler.includes(kategori))
      && tokens.every(token => item.aranan.includes(` ${token}`)));
    const matches = suz ? base.filter(item => item.kategoriler.includes(suz)) : base;
    const start = Math.max(0, Math.floor(Number(offset) || 0));
    const target = start === 0 && video ? matches.findIndex(item => item.videoId === video) : -1;
    const end = target >= PAGE_SIZE && target < MAX_REACH ? Math.ceil((target + 1) / PAGE_SIZE) * PAGE_SIZE : start + PAGE_SIZE;
    const result = {
      toplam: matches.length,
      sonraki: end < matches.length ? end : null,
      items: matches.slice(start, end).map(item => toPublicVideo(catalog, item))
    };
    if (start > 0) return result;
    const filterType = kategori && typeOf(kategori) === 'hoca' ? 'kitap' : 'hoca';
    const counts = new Map();
    base.forEach(item => item.kategoriler.filter(key => typeOf(key) === filterType && isTopLevel(key))
      .forEach(key => counts.set(key, (counts.get(key) || 0) + 1)));
    return {
      ...result,
      ad: kategori ? nameOf(catalog.names, kategori) : '',
      yol: kategori ? ancestorsOf(kategori).map(key => ({ anahtar: key, ad: nameOf(catalog.names, key) })).filter(({ ad }) => ad) : [],
      altlar: kategori ? subcategories(catalog, kategori, suz) : [],
      suzgecler: [...counts].map(([key, count]) => category(catalog, key, count)).sort((left, right) => right.sayi - left.sayi)
    };
  }

  return { getNurOverview, listNurSections, listNurVideos };
}

module.exports = {
  NUR_CATEGORY_COLLECTION,
  NUR_VIDEO_COLLECTION,
  createNurPenceresiService,
  isNurCategoryKey,
  lessonOf,
  orderVideos
};
