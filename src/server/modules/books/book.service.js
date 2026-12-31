'use strict';

// Kitaplık kitaplarını MongoDB'deki içerik koleksiyonlarından okur:
//   books          kitap başına bir belge (künye, içindekiler, contentVersion)
//   book_sections  okuma birimi başına bir belge ({ book, index }): sure, sayfa, bâb veya vakit
// Başka kitabın bölümlerini kullanan kitap (Mealli Kur'an, `contentOf`) o kitabın içindekileri ve
// bölümleriyle döner; yalnız açılış görünümü (`defaultView`) farklıdır.

const BOOKS_COLLECTION = 'books';
const SECTIONS_COLLECTION = 'book_sections';
const GLOSSARIES_COLLECTION = 'book_glossaries';
const SLUG_PATTERN = /^[a-z0-9-]{1,80}$/;
const MAX_SECTIONS_PER_REQUEST = 20;
const BOOKS_CACHE_MS = 5 * 60 * 1000;
// İndirme paketleri sürümüyle bellekte tutulur; en son kullanılan bu kadarı kalır.
const PACKAGE_CACHE_SIZE = 4;
// Liste sırası: önce Kur'an rafı (Kur'an, Cevşen, Tesbihat, evrad), sonra Risale-i Nur (külliyat sırasıyla), sonra diğerleri.
const KIND_ORDER = { kuran: 0, cevsen: 1, tesbihat: 2, evrad: 3, risale: 4 };
const LIST_FIELDS = [
  'slug', 'title', 'author', 'kind', 'collection', 'order', 'unit', 'defaultView', 'contentOf',
  'sectionCount', 'ayahCount', 'pageCount', 'firstPage', 'lastPage', 'contentVersion'
];

function normalizeSlug(value) {
  return typeof value === 'string' && SLUG_PATTERN.test(value) ? value : null;
}

// Sorgu değerini pozitif tam sayıya çevirir; geçersizse `fallback`.
function normalizePositiveInt(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const number = Number(value);
  return Number.isInteger(number) && number > 0 && number < 1e6 ? number : null;
}

function publicSources(sources) {
  return (Array.isArray(sources) ? sources : []).map(({ notice: _notice, ...source }) => source);
}

function toListItem(book) {
  const item = {};
  for (const field of LIST_FIELDS) {
    if (book[field] !== undefined && book[field] !== null) item[field] = book[field];
  }
  item.attribution = publicSources(book.sources).map(source => source.attribution).filter(Boolean);
  return item;
}

function compareBooks(a, b) {
  const kind = (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9);
  if (kind) return kind;
  // Aynı metnin mealli baskısı asıl kitaptan sonra gelir; evradda sırayı `order` belirler (Mealli Hizbü'l-Hakaik ikincidir).
  if (a.kind !== 'evrad' && Boolean(a.contentOf) !== Boolean(b.contentOf)) return a.contentOf ? 1 : -1;
  return (a.order ?? 999) - (b.order ?? 999) || String(a.title).localeCompare(String(b.title), 'tr');
}

// Bir kitabın okunabilir bölüm aralığı: Kur'an'da 1..sure sayısı, Risale'de basılı sayfa aralığı.
function sectionRange(book) {
  if (book.unit === 'sayfa') return { first: book.firstPage, last: book.lastPage };
  return { first: 1, last: book.sectionCount };
}

function createBookService({ getCollection, now = () => Date.now() }) {
  let cache = null;
  let glossaryCache = null;
  const packageCache = new Map();

  // Risale lügati ile Arapça ibare paketi (`risale-ibare`) ayrı aktarılır, tek yanıtta (`passages`) döner;
  // çevrimdışı saklama ve okuyucudaki yükleme tek pakettir. İbare paketi yoksa lügat yalnız döner.
  async function getRisaleGlossary() {
    if (glossaryCache && now() - glossaryCache.loadedAt < BOOKS_CACHE_MS) return glossaryCache.value;
    const collection = await getCollection(GLOSSARIES_COLLECTION);
    const [glossary, passages] = await Promise.all([
      collection.findOne({ _id: 'risale' }, { projection: { _id: 0, contentVersion: 1, source: 1, entries: 1 } }),
      collection.findOne({ _id: 'risale-ibare' }, {
        projection: { _id: 0, contentVersion: 1, source: 1, entries: 1, ayat: 1, sures: 1 }
      })
    ]);
    if (!glossary?.contentVersion || !Array.isArray(glossary.entries) || !glossary.entries.length) return null;
    const value = passages?.contentVersion && Array.isArray(passages.entries) && passages.entries.length
      ? { ...glossary, contentVersion: `${glossary.contentVersion}.${passages.contentVersion}`, passages }
      : glossary;
    glossaryCache = { loadedAt: now(), value };
    return value;
  }

  async function loadBooks() {
    if (cache && now() - cache.loadedAt < BOOKS_CACHE_MS) return cache.bySlug;
    const collection = await getCollection(BOOKS_COLLECTION);
    const documents = await collection
      .find({}, { projection: { _id: 0, createdAt: 0, risaleTocBase: 0 } })
      .toArray();
    cache = { loadedAt: now(), bySlug: new Map(documents.map(book => [book.slug, book])) };
    return cache.bySlug;
  }

  async function listBooks() {
    const books = await loadBooks();
    return [...books.values()].sort(compareBooks).map(toListItem);
  }

  // Kitabın tam künyesi (içindekiler dahil). `contentOf` taşıyan kitap, içeriğini aldığı kitabın
  // içindekileri ve cüz listesiyle döner. Bulunamazsa null.
  async function getBook(slugValue) {
    const slug = normalizeSlug(slugValue);
    if (!slug) return null;
    const books = await loadBooks();
    const book = books.get(slug);
    if (!book) return null;
    const base = book.contentOf ? books.get(book.contentOf) : book;
    if (!base) return null;
    const { updatedAt, ...rest } = book;
    return {
      ...rest,
      toc: base.toc || [],
      ...(base.juzs ? { juzs: base.juzs } : {}),
      sources: publicSources(book.sources),
      contentVersion: base.contentVersion || book.contentVersion || null,
      updatedAt: updatedAt instanceof Date ? updatedAt.toISOString() : updatedAt || null
    };
  }

  /**
   * Ardışık bölümler: `from` (varsayılan ilk bölüm) ile başlayan en fazla `count` (1–20) bölüm.
   * Kitap yoksa ya da `from` aralık dışındaysa null; sorgu değerleri bozuksa { error: 'invalid' }.
   */
  async function getSections(slugValue, { from, count } = {}) {
    const book = await getBook(slugValue);
    if (!book) return null;
    const range = sectionRange(book);
    const start = normalizePositiveInt(from, range.first);
    const size = normalizePositiveInt(count, 1);
    if (start === null || size === null) return { error: 'invalid' };
    if (start < range.first || start > range.last) return null;
    const end = Math.min(start + Math.min(size, MAX_SECTIONS_PER_REQUEST) - 1, range.last);

    const collection = await getCollection(SECTIONS_COLLECTION);
    const sections = await collection
      .find(
        { book: book.contentOf || book.slug, index: { $gte: start, $lte: end } },
        { projection: { _id: 0, book: 0, updatedAt: 0, tafsir: 0 } }
      )
      .sort({ index: 1 })
      .toArray();

    return {
      book: book.slug,
      contentVersion: book.contentVersion,
      from: start,
      to: end,
      previous: start > range.first ? start - 1 : null,
      next: end < range.last ? end + 1 : null,
      sections
    };
  }

  async function getTafsir(slug, chapter, verse) {
    const index = normalizePositiveInt(chapter);
    const ayah = normalizePositiveInt(verse);
    if (!index || !ayah) return { error: 'invalid' };
    const book = await getBook(slug);
    if (book?.kind !== 'kuran' || index > book.sectionCount) return null;
    const collection = await getCollection(SECTIONS_COLLECTION);
    const section = await collection.findOne(
      { book: book.contentOf || book.slug, index },
      { projection: { _id: 0, tafsir: { $elemMatch: { from: { $lte: ayah }, to: { $gte: ayah } } } } }
    );
    return section?.tafsir?.[0] || null;
  }

  /**
   * Uygulamanın internetsiz okuma için indirdiği paket: kitabın tüm bölümleri ve aynı bölümleri paylaşan
   * kitapların künyeleri (Kur'an indirilince Mealli Kur'an da açılır; ikisi tek pakettir). Bulunamazsa null.
   */
  async function loadPackage(slugValue) {
    const book = await getBook(slugValue);
    if (!book) return null;
    const base = book.contentOf || book.slug;
    const cached = packageCache.get(base);
    if (cached && cached.contentVersion === book.contentVersion) {
      packageCache.delete(base);
      packageCache.set(base, cached);
      return cached;
    }
    const books = await loadBooks();
    const related = await Promise.all([...books.values()]
      .filter(item => (item.contentOf || item.slug) === base)
      .sort(compareBooks)
      .map(item => getBook(item.slug)));

    const collection = await getCollection(SECTIONS_COLLECTION);
    const sections = await collection
      .find({ book: base }, { projection: { _id: 0, book: 0, updatedAt: 0 } })
      .sort({ index: 1 })
      .toArray();

    const value = { base, contentVersion: book.contentVersion, books: related.filter(Boolean), sections };
    const entry = { contentVersion: book.contentVersion, value, body: null };
    packageCache.delete(base);
    packageCache.set(base, entry);
    while (packageCache.size > PACKAGE_CACHE_SIZE) packageCache.delete(packageCache.keys().next().value);
    return entry;
  }

  async function getPackage(slugValue) {
    return (await loadPackage(slugValue))?.value || null;
  }

  // Paketin yanıt gövdesi. Kur'an paketi tefsiriyle birkaç MB tuttuğundan her istekte yeniden
  // serileştirilmez; aynı sürüm için bir kez üretilip paketle birlikte bellekte kalır.
  async function getPackageBody(slugValue) {
    const entry = await loadPackage(slugValue);
    if (!entry) return null;
    if (!entry.body) {
      const text = JSON.stringify({ success: true, ...entry.value });
      entry.body = { text, size: Buffer.byteLength(text) };
    }
    return entry.body;
  }

  function clearCache() {
    cache = null;
    glossaryCache = null;
    packageCache.clear();
  }

  return { clearCache, getBook, getPackage, getPackageBody, getRisaleGlossary, getSections, getTafsir, listBooks };
}

module.exports = {
  BOOKS_COLLECTION,
  GLOSSARIES_COLLECTION,
  MAX_SECTIONS_PER_REQUEST,
  SECTIONS_COLLECTION,
  createBookService,
  normalizePositiveInt,
  normalizeSlug
};
