'use strict';

const { ObjectId } = require('mongodb');

const { foldText, foldWithMap, highlightRanges, matchToken, searchTokens } = require('../../shared/text-search');
const { isArticleSlug, isObjectIdHex, normalizeParagraphs } = require('./article-content');

const PREVIEW_DEFAULT_PER_CATEGORY = 4;
const PREVIEW_MAX_PER_CATEGORY = 8;
const PAGE_DEFAULT_LIMIT = 6;
const PAGE_MAX_LIMIT = 12;
const MAX_CATEGORY_LENGTH = 80;
const MAX_TEXT_LENGTH = 220;
const DEFAULT_CACHE_TTL_MS = 60 * 1000;
const SEARCH_DEFAULT_LIMIT = 20;
const SEARCH_MAX_LIMIT = 40;
const SEARCH_MAX_LENGTH = 100;
const SEARCH_CORPUS_MAX = 5000;

// Veritabanında kaynak sitenin İngilizce kategori adları durur; kullanıcıya Türkçe adlar gösterilir.
// Eski ad hâlâ kabul edilir (eski istemci/önbellek) ve veritabanı sonradan güncellenirse de çalışır.
const CATEGORY_DISPLAY_NAMES = Object.freeze({
  'Think It': 'Düşün',
  'Use It': 'Anla'
});

const SEARCH_FIELD_WEIGHTS = { title: 4, category: 2, text: 1 };

const ARTICLE_PROJECTION = {
  title: 1,
  text: 1,
  category: 1,
  category_url: 1,
  image_url: 1,
  destination_url: 1,
  slug: 1,
  date: 1,
  reading_minutes: 1
};

// Okuma sayfası ve internetsiz paket kart alanlarına ek olarak tam metni taşır.
const ARTICLE_DETAIL_PROJECTION = {
  ...ARTICLE_PROJECTION,
  content: 1
};

// Tam metni hazırlanmış makaleler (scripts/import-article-contents.js).
const HAS_CONTENT_FILTER = { reading_minutes: { $gt: 0 } };

function clampInteger(value, fallback, min, max) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}

// `?category[$ne]=x` gibi nesne değerleri sorguya sızmasın diye yalnız düz metin kabul edilir.
function normalizeCategory(value) {
  if (typeof value !== 'string') return null;
  const category = value.trim();
  if (!category || category.length > MAX_CATEGORY_LENGTH) return null;
  return category;
}

function displayCategoryName(category) {
  return Object.hasOwn(CATEGORY_DISPLAY_NAMES, category) ? CATEGORY_DISPLAY_NAMES[category] : category;
}

// Gösterilen ad (ya da eski ad) için veritabanında geçebilecek tüm yazımlar.
function storedCategoryNames(category) {
  const display = displayCategoryName(category);
  const names = new Set([category, display]);
  for (const [stored, shown] of Object.entries(CATEGORY_DISPLAY_NAMES)) {
    if (shown === display) names.add(stored);
  }
  return [...names];
}

function categoryFilter(category) {
  const names = storedCategoryNames(category);
  return names.length > 1 ? { category: { $in: names } } : { category };
}

function truncateText(value, maxLength = MAX_TEXT_LENGTH) {
  const text = String(value || '').trim();
  return text.length <= maxLength ? text : `${text.slice(0, maxLength).trimEnd()}…`;
}

function readingMinutesOf(document) {
  const minutes = Number(document.reading_minutes);
  return Number.isInteger(minutes) && minutes > 0 ? minutes : 0;
}

// Liste yanıtlarında makalenin tam metni taşınmaz; kartlarda yalnız kısa özet görünür.
// `reading_minutes` > 0 ise makale uygulama içinde okunabilir (`slug` ile açılır).
function toPublicArticle(document) {
  return {
    id: String(document._id),
    slug: isArticleSlug(document.slug) ? document.slug : '',
    title: String(document.title || ''),
    text: truncateText(document.text),
    category: displayCategoryName(document.category || ''),
    category_url: document.category_url || '',
    image_url: document.image_url || '',
    destination_url: document.destination_url || '',
    date: typeof document.date === 'string' ? document.date : '',
    reading_minutes: readingMinutesOf(document)
  };
}

// Okuma sayfası: kart alanları + düz metin paragrafları.
function toArticleDetail(document) {
  return {
    ...toPublicArticle(document),
    content: normalizeParagraphs(document.content)
  };
}

// Adresteki makale anahtarı: kısa ad ("inkar-mumkun-mu") ya da eski kayıtlar için 24 haneli kimlik.
function normalizeArticleKey(value) {
  if (typeof value !== 'string') return null;
  const key = value.trim().toLowerCase();
  return isArticleSlug(key) || isObjectIdHex(key) ? key : null;
}

function articleKeyFilter(key) {
  if (!isObjectIdHex(key)) return { slug: key };
  return { $or: [{ slug: key }, { _id: new ObjectId(key) }] };
}

// ---------- Arama ----------

// `?q[$ne]=x` gibi nesne değerleri reddedilir; çok uzun sorgu kırpılır.
function normalizeSearchQuery(value) {
  if (typeof value !== 'string') return null;
  return value.trim().slice(0, SEARCH_MAX_LENGTH);
}

function toSearchEntry(document) {
  const article = toPublicArticle(document);
  return {
    article,
    folded: {
      title: foldText(document.title),
      category: foldText(displayCategoryName(document.category)),
      text: foldText(document.text)
    }
  };
}

function scoreEntry(entry, tokens, phrase) {
  let score = 0;
  let matched = 0;
  for (const token of tokens) {
    let best = 0;
    for (const field of Object.keys(SEARCH_FIELD_WEIGHTS)) {
      const match = matchToken(entry.folded[field], token);
      if (match) best = Math.max(best, SEARCH_FIELD_WEIGHTS[field] * match.factor);
    }
    if (best > 0) {
      matched += 1;
      score += best;
    }
  }
  if (!matched) return null;
  if (matched === tokens.length) score += 3;
  if (phrase) {
    if (entry.folded.title.includes(phrase)) score += 8;
    else if (entry.folded.text.includes(phrase)) score += 4;
  }
  return { score, matched };
}

// Günün makalesi: gün Türkiye saatiyle 00.00'da değişir. Liste, uzunluğuyla aralarında asal bir adımla dolaşılır;
// böylece bütün makaleler bitmeden aynısı gelmez ve art arda günler farklı kategorilere düşer.
// public/offline-worker.js internetsizken aynı hesabı yapar; ikisi birlikte değişir (test doğrular).
const DAY_MS = 24 * 60 * 60 * 1000;
const TURKEY_OFFSET_MS = 3 * 60 * 60 * 1000;

function turkeyDayNumber(timestamp) {
  return Math.floor((timestamp + TURKEY_OFFSET_MS) / DAY_MS);
}

function dailyArticleIndex(total, day) {
  const divisor = (a, b) => (b ? divisor(b, a % b) : a);
  let step = Math.max(1, Math.round(total * 0.618));
  while (divisor(step, total) !== 1) step += 1;
  return (day * step) % total;
}

function createArticleService({ getCollection, now = Date.now, cacheTtlMs = DEFAULT_CACHE_TTL_MS }) {
  const previewCache = new Map();
  let searchCorpus = null;
  let offlineCache = null;
  let dailyPick = null;

  // Tek makalenin tam metni; anahtar geçersizse `null`, makale yoksa ya da metni hazır değilse `false`.
  async function getArticle(rawKey) {
    const key = normalizeArticleKey(rawKey);
    if (!key) return null;
    const collection = await getCollection();
    const document = await collection.findOne(articleKeyFilter(key), { projection: ARTICLE_DETAIL_PROJECTION });
    if (!document) return false;
    const article = toArticleDetail(document);
    return article.content.length ? article : false;
  }

  // Uygulamanın internetsiz okuma paketi: tam metni hazır tüm makaleler (kategori, `_id` sırasıyla).
  // Toplam ~1 MB metindir; Kitaplık'tan indirildiğinde gönderilir ve kısa süre bellekte tutulur.
  async function listOfflineArticles() {
    if (offlineCache && now() - offlineCache.createdAt < cacheTtlMs) return offlineCache.promise;
    const promise = (async () => {
      const collection = await getCollection();
      const documents = await collection.find(HAS_CONTENT_FILTER, { projection: ARTICLE_DETAIL_PROJECTION })
        .sort({ category: 1, _id: 1 })
        .limit(SEARCH_CORPUS_MAX)
        .toArray();
      const articles = documents.map(toArticleDetail).filter(article => article.content.length);
      return { generatedAt: new Date(now()).toISOString(), total: articles.length, articles };
    })();
    offlineCache = { promise, createdAt: now() };
    promise.catch(() => {
      if (offlineCache?.promise === promise) offlineCache = null;
    });
    return promise;
  }

  // Günün makalesi (herkeste aynı). Seçim gün boyu tutulur: gün içinde makale eklenmesi seçimi değiştirmez.
  async function getDailyArticle() {
    const day = turkeyDayNumber(now());
    if (dailyPick?.day === day) {
      const article = await getArticle(dailyPick.key);
      if (article) return article;
    }
    const { articles } = await listOfflineArticles();
    if (!articles.length) return false;
    const article = articles[dailyArticleIndex(articles.length, day)];
    dailyPick = { day, key: article.slug || article.id };
    return article;
  }

  async function listCategoryPage(category, options = {}) {
    const normalized = normalizeCategory(category);
    if (!normalized) return null;
    const offset = clampInteger(options.offset, 0, 0, 100000);
    const limit = clampInteger(options.limit, PAGE_DEFAULT_LIMIT, 1, PAGE_MAX_LIMIT);

    const collection = await getCollection();
    const filter = categoryFilter(normalized);
    const [documents, total] = await Promise.all([
      collection.find(filter, { projection: ARTICLE_PROJECTION })
        .sort({ _id: 1 })
        .skip(offset)
        .limit(limit)
        .toArray(),
      collection.countDocuments(filter)
    ]);

    return {
      articles: documents.map(toPublicArticle),
      total,
      hasMore: offset + documents.length < total
    };
  }

  async function buildPreview(perCategory) {
    const collection = await getCollection();
    const names = [...new Set((await collection.distinct('category'))
      .map(normalizeCategory)
      .filter(Boolean)
      .map(displayCategoryName))]
      .sort((left, right) => left.localeCompare(right, 'tr'));

    const categories = await Promise.all(names.map(async category => {
      const filter = categoryFilter(category);
      const [documents, total] = await Promise.all([
        collection.find(filter, { projection: ARTICLE_PROJECTION })
          .sort({ _id: 1 })
          .limit(perCategory)
          .toArray(),
        collection.countDocuments(filter)
      ]);
      return { category, total, articles: documents.map(toPublicArticle) };
    }));
    return { categories };
  }

  // Her kategorinin ilk birkaç makalesi tek yanıtta döner; sekme açılırken önceden hazırlanır.
  async function listPreview(requestedPerCategory) {
    const perCategory = clampInteger(
      requestedPerCategory,
      PREVIEW_DEFAULT_PER_CATEGORY,
      1,
      PREVIEW_MAX_PER_CATEGORY
    );
    const cached = previewCache.get(perCategory);
    if (cached && now() - cached.createdAt < cacheTtlMs) return cached.value;

    const value = await buildPreview(perCategory);
    previewCache.set(perCategory, { value, createdAt: now() });
    return value;
  }

  // Makale sayısı küçük olduğundan (yüzlerce) arama, kısa süre önbelleğe alınan katlanmış bir
  // kopya üzerinde bellekte yapılır; Mongo regex'i Türkçe harfleri (ı/İ, â) doğru eşleyemez.
  async function loadSearchCorpus() {
    if (searchCorpus && now() - searchCorpus.createdAt < cacheTtlMs) return searchCorpus.promise;
    const promise = (async () => {
      const collection = await getCollection();
      const documents = await collection.find({}, { projection: ARTICLE_PROJECTION })
        .sort({ _id: 1 })
        .limit(SEARCH_CORPUS_MAX)
        .toArray();
      return documents.map(toSearchEntry);
    })();
    searchCorpus = { promise, createdAt: now() };
    promise.catch(() => {
      if (searchCorpus?.promise === promise) searchCorpus = null;
    });
    return promise;
  }

  async function searchArticles(rawQuery, options = {}) {
    const query = normalizeSearchQuery(rawQuery);
    if (query === null) return null;
    const limit = clampInteger(options.limit, SEARCH_DEFAULT_LIMIT, 1, SEARCH_MAX_LIMIT);
    const tokens = searchTokens(query);
    if (!tokens.length) return { query, total: 0, articles: [] };

    const phrase = tokens.length > 1 ? foldText(query) : '';
    const required = Math.ceil(tokens.length / 2);
    const corpus = await loadSearchCorpus();
    const ranked = [];
    for (const entry of corpus) {
      const result = scoreEntry(entry, tokens, phrase);
      if (result && result.matched >= required) ranked.push({ entry, ...result });
    }
    ranked.sort((left, right) => right.matched - left.matched
      || right.score - left.score
      || left.entry.article.title.localeCompare(right.entry.article.title, 'tr'));

    return {
      query,
      total: ranked.length,
      articles: ranked.slice(0, limit).map(({ entry }) => ({
        ...entry.article,
        matches: {
          title: highlightRanges(entry.article.title, tokens),
          text: highlightRanges(entry.article.text, tokens)
        }
      }))
    };
  }

  return { getArticle, getDailyArticle, listCategoryPage, listOfflineArticles, listPreview, searchArticles };
}

module.exports = {
  ARTICLE_DETAIL_PROJECTION,
  ARTICLE_PROJECTION,
  PAGE_DEFAULT_LIMIT,
  PAGE_MAX_LIMIT,
  PREVIEW_DEFAULT_PER_CATEGORY,
  PREVIEW_MAX_PER_CATEGORY,
  SEARCH_MAX_LIMIT,
  CATEGORY_DISPLAY_NAMES,
  clampInteger,
  createArticleService,
  dailyArticleIndex,
  displayCategoryName,
  foldText,
  foldWithMap,
  normalizeArticleKey,
  normalizeCategory,
  normalizeSearchQuery,
  searchTokens,
  toArticleDetail,
  toPublicArticle,
  truncateText
};
