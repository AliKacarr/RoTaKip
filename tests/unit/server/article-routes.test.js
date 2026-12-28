'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  PAGE_MAX_LIMIT,
  PREVIEW_MAX_PER_CATEGORY,
  SEARCH_MAX_LIMIT,
  createArticleService,
  dailyArticleIndex,
  displayCategoryName,
  foldText,
  foldWithMap,
  normalizeCategory,
  normalizeSearchQuery,
  searchTokens,
  toPublicArticle,
  truncateText
} = require('../../../src/server/modules/content/article.service');
const { registerContentRoutes } = require('../../../src/server/modules/content/content.routes');

function createFakeCollection(documents) {
  const calls = { find: 0, distinct: 0, filters: [], skips: [], limits: [], sorts: [] };
  return {
    calls,
    async distinct() {
      calls.distinct += 1;
      return [...new Set(documents.map(document => document.category))];
    },
    async countDocuments(filter) {
      return documents.filter(document => document.category === filter.category).length;
    },
    find(filter, options) {
      calls.find += 1;
      calls.filters.push(filter);
      calls.projection = options.projection;
      let skip = 0;
      let limit = Infinity;
      return {
        sort(order) {
          calls.sorts.push(order);
          return this;
        },
        skip(value) {
          skip = value;
          calls.skips.push(value);
          return this;
        },
        limit(value) {
          limit = value;
          calls.limits.push(value);
          return this;
        },
        async toArray() {
          return documents
            .filter(document => document.category === filter.category)
            .slice(skip, skip + limit);
        }
      };
    }
  };
}

function makeArticles(category, count) {
  return Array.from({ length: count }, (_, index) => ({
    _id: `${category}-${index + 1}`,
    title: `${category} makalesi ${index + 1}`,
    text: 'Uzun metin '.repeat(60),
    category,
    category_url: 'https://example.com/kategori',
    image_url: 'https://example.com/resim.jpg',
    destination_url: `https://example.com/${category}/${index + 1}`
  }));
}

function createFakeApp() {
  const routes = new Map();
  return {
    routes,
    get(routePath, ...handlers) {
      routes.set(routePath, handlers.at(-1));
    }
  };
}

function createResponse() {
  return {
    body: null,
    headers: {},
    statusCode: 200,
    json(body) {
      this.body = body;
      return this;
    },
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(statusCode) {
      this.statusCode = statusCode;
      return this;
    }
  };
}

test('makale kategorisi yalnız düz ve makul uzunlukta metin olarak kabul edilir', () => {
  assert.equal(normalizeCategory('  Kader '), 'Kader');
  assert.equal(normalizeCategory(''), null);
  assert.equal(normalizeCategory('   '), null);
  assert.equal(normalizeCategory({ $ne: 'Kader' }), null);
  assert.equal(normalizeCategory(['Kader']), null);
  assert.equal(normalizeCategory('a'.repeat(81)), null);
  assert.equal(normalizeCategory(undefined), null);
});

test('liste yanıtında makale metni kısaltılır ve yalnız kart alanları döner', () => {
  assert.equal(truncateText('kısa'), 'kısa');
  assert.equal(truncateText('a'.repeat(300)).length, 221);

  const article = toPublicArticle({
    _id: 'x1', title: 'Başlık', text: 'b'.repeat(500), category: 'Kader', secret: 'gizli'
  });
  assert.deepEqual(Object.keys(article).sort(), [
    'category', 'category_url', 'date', 'destination_url', 'id', 'image_url', 'reading_minutes',
    'slug', 'text', 'title'
  ]);
  // Tam metin (content) liste yanıtında taşınmaz; metni olmayan makale okuma sayfasında açılmaz.
  assert.equal(article.reading_minutes, 0);
  assert.equal(article.slug, '');
  assert.equal(article.id, 'x1');
  assert.equal(article.text.length, 221);
});

test('veritabanındaki İngilizce kategori adları Türkçe gösterilir ve her iki adla da sorgulanır', async () => {
  assert.equal(displayCategoryName('Think It'), 'Düşün');
  assert.equal(displayCategoryName('Use It'), 'Anla');
  assert.equal(displayCategoryName('Kader'), 'Kader');
  assert.equal(toPublicArticle({ _id: 'x', title: 'T', category: 'Use It' }).category, 'Anla');

  const documents = [
    { _id: 'a', title: 'A', text: 'a', category: 'Think It' },
    { _id: 'b', title: 'B', text: 'b', category: 'Kader' }
  ];
  const filters = [];
  const collection = {
    async distinct() { return ['Think It', 'Kader']; },
    async countDocuments() { return 1; },
    find(filter) {
      filters.push(filter);
      return {
        sort() { return this; },
        skip() { return this; },
        limit() { return this; },
        async toArray() { return documents.filter(document => filter.category.$in?.includes(document.category) ?? document.category === filter.category); }
      };
    }
  };
  const service = createArticleService({ getCollection: async () => collection });

  const page = await service.listCategoryPage('Düşün');
  assert.deepEqual(filters.at(-1), { category: { $in: ['Düşün', 'Think It'] } });
  assert.deepEqual(page.articles.map(article => article.category), ['Düşün']);
  await service.listCategoryPage('Think It');
  assert.deepEqual(filters.at(-1), { category: { $in: ['Think It', 'Düşün'] } });

  const preview = await service.listPreview();
  assert.deepEqual(preview.categories.map(item => item.category), ['Düşün', 'Kader']);
});

test('kategori sayfası sıralı, offset/limit ile sayfalanır ve hasMore doğru hesaplanır', async () => {
  const collection = createFakeCollection(makeArticles('Kader', 10));
  const service = createArticleService({ getCollection: async () => collection });

  const first = await service.listCategoryPage('Kader', { offset: 0, limit: 4 });
  assert.equal(first.articles.length, 4);
  assert.equal(first.total, 10);
  assert.equal(first.hasMore, true);
  assert.deepEqual(collection.calls.sorts.at(-1), { _id: 1 });
  assert.deepEqual(collection.calls.filters.at(-1), { category: 'Kader' });
  assert.equal(collection.calls.projection.text, 1);

  const last = await service.listCategoryPage('Kader', { offset: 8, limit: 4 });
  assert.deepEqual(last.articles.map(article => article.id), ['Kader-9', 'Kader-10']);
  assert.equal(last.hasMore, false);

  await service.listCategoryPage('Kader', { offset: -5, limit: 100000 });
  assert.equal(collection.calls.skips.at(-1), 0);
  assert.equal(collection.calls.limits.at(-1), PAGE_MAX_LIMIT);

  assert.equal(await service.listCategoryPage({ $ne: 'Kader' }), null);
  assert.equal(await service.listCategoryPage(''), null);
});

test('önizleme her kategorinin ilk makalelerini döner ve kısa süre önbelleğe alınır', async () => {
  let currentTime = 1000;
  const collection = createFakeCollection([
    ...makeArticles('Kader', 6),
    ...makeArticles('Evrim', 2)
  ]);
  const service = createArticleService({
    getCollection: async () => collection,
    now: () => currentTime,
    cacheTtlMs: 500
  });

  const preview = await service.listPreview('3');
  assert.deepEqual(preview.categories.map(item => item.category), ['Evrim', 'Kader']);
  const kader = preview.categories.find(item => item.category === 'Kader');
  assert.equal(kader.total, 6);
  assert.equal(kader.articles.length, 3);
  const evrim = preview.categories.find(item => item.category === 'Evrim');
  assert.equal(evrim.articles.length, 2);

  await service.listPreview('3');
  assert.equal(collection.calls.distinct, 1);

  currentTime += 501;
  await service.listPreview('3');
  assert.equal(collection.calls.distinct, 2);

  await service.listPreview('999');
  assert.equal(collection.calls.limits.at(-1), PREVIEW_MAX_PER_CATEGORY);
});

test('makale API rotaları önizleme ve sayfalı kategori listesini döner', async () => {
  const collection = createFakeCollection(makeArticles('Kader', 5));
  const articleService = createArticleService({ getCollection: async () => collection });
  const app = createFakeApp();
  registerContentRoutes(app, { articleService });

  const previewResponse = createResponse();
  await app.routes.get('/api/articles/preview')({ query: { perCategory: '2' } }, previewResponse);
  assert.equal(previewResponse.body.success, true);
  assert.equal(previewResponse.body.categories[0].articles.length, 2);
  assert.match(previewResponse.headers['Cache-Control'], /max-age=60/);

  const pageResponse = createResponse();
  await app.routes.get('/api/articles')({ query: { category: 'Kader', offset: '2', limit: '2' } }, pageResponse);
  assert.equal(pageResponse.body.success, true);
  assert.deepEqual(pageResponse.body.articles.map(article => article.id), ['Kader-3', 'Kader-4']);
  assert.equal(pageResponse.body.hasMore, true);
  assert.equal(pageResponse.body.total, 5);

  const invalidResponse = createResponse();
  await app.routes.get('/api/articles')({ query: { category: { $ne: 'x' } } }, invalidResponse);
  assert.equal(invalidResponse.statusCode, 400);
  assert.equal(invalidResponse.body.success, false);
});

function createSearchCollection(documents) {
  const calls = { find: 0 };
  return {
    calls,
    find() {
      calls.find += 1;
      let limit = Infinity;
      return {
        sort() { return this; },
        limit(value) { limit = value; return this; },
        async toArray() { return documents.slice(0, limit); }
      };
    }
  };
}

const SEARCH_DOCUMENTS = [
  { _id: 'a1', title: 'Allah’ın Varlığı Hakkında Şüphe', text: 'Varlık delilleri üzerine kısa bir yazı.', category: 'Use It' },
  { _id: 'a2', title: 'Deprem Kader mi?', text: 'Afetler ve kaderin anlamı.', category: 'Kader' },
  { _id: 'a3', title: 'Kâinatın Yaratılış Gayesi', text: 'Evren boşuna mı var?', category: 'Sen Kimsin' },
  { _id: 'a4', title: 'Kötülükler Neden Var?', text: 'Kötülüğe izin verilmesinin hikmeti.', category: 'Kader' },
  { _id: 'a5', title: 'Evrim İdeolojisi', text: 'Bilim ve ideoloji farkı.', category: 'Evrim' }
];

test('arama metni Türkçe harf ve aksan duyarsız katlanır, vurgu aralıkları özgün metne eşlenir', () => {
  assert.equal(foldText('İSLAM’DA Kâinat, Ölüm!'), 'islamda kainat olum');
  assert.equal(foldText('KADER  nedir?'), 'kader nedir');
  const { folded, map } = foldWithMap('Allah’ın Varlığı');
  assert.equal(folded, 'allahin varligi');
  const start = folded.indexOf('varligi');
  assert.deepEqual([map[start][0], map[start + 6][1]], [9, 16]);

  assert.equal(normalizeSearchQuery({ $ne: 'x' }), null);
  assert.equal(normalizeSearchQuery('  kader  '), 'kader');
  assert.equal(normalizeSearchQuery('a'.repeat(300)).length, 100);
  assert.deepEqual(searchTokens('Kader nedir?'), ['kader']);
  assert.deepEqual(searchTokens('ne nedir'), ['ne', 'nedir']);
  assert.deepEqual(searchTokens('a'), []);
});

test('makale araması başlık eşleşmesini öne alır, çekim eklerini tanır ve vurgu aralığı döner', async () => {
  const collection = createSearchCollection(SEARCH_DOCUMENTS);
  const service = createArticleService({ getCollection: async () => collection });

  const kainat = await service.searchArticles('KAINAT');
  assert.deepEqual(kainat.articles.map(article => article.id), ['a3']);
  assert.deepEqual(kainat.articles[0].matches.title, [[0, 6]]);

  const allah = await service.searchArticles('allahin varligi');
  assert.equal(allah.articles[0].id, 'a1');
  assert.deepEqual(allah.articles[0].matches.title, [[0, 8], [9, 16]]);

  // "kötülüğe" ile "kötülükler" aynı kökten (kotulu) eşleşir; soru sözcükleri yok sayılır.
  const evil = await service.searchArticles('kötülüğe neden izin var');
  assert.equal(evil.articles[0].id, 'a4');

  const kader = await service.searchArticles('Kader nedir?');
  assert.deepEqual(kader.articles.map(article => article.id), ['a2', 'a4']);
  assert.ok(kader.articles.every(article => Array.isArray(article.matches.text)));

  // Kısa sözcükler kelime içinde aranmaz: "ev" "Deprem"/"Kader" içinde değil, "Evren"/"Evrim" başında eşleşir.
  const ev = await service.searchArticles('ev');
  assert.deepEqual(ev.articles.map(article => article.id).sort(), ['a3', 'a5']);

  assert.deepEqual(await service.searchArticles('x'), { query: 'x', total: 0, articles: [] });
  assert.equal(await service.searchArticles(['kader']), null);
  assert.equal((await service.searchArticles('kader', { limit: 1 })).articles.length, 1);
  assert.equal(collection.calls.find, 1, 'katlanmış makale kopyası önbellekten kullanılır');
});

test('arama rotası sonuçları döner, geçersiz sorguda 400 verir ve limiti sınırlar', async () => {
  const collection = createSearchCollection(SEARCH_DOCUMENTS);
  const articleService = createArticleService({ getCollection: async () => collection });
  const app = createFakeApp();
  registerContentRoutes(app, { articleService });
  const handler = app.routes.get('/api/articles/search');

  const response = createResponse();
  await handler({ query: { q: 'evrim', limit: '999' } }, response);
  assert.equal(response.body.success, true);
  assert.equal(response.body.total, 1);
  assert.equal(response.body.articles[0].id, 'a5');
  assert.ok(SEARCH_MAX_LIMIT >= response.body.articles.length);
  assert.match(response.headers['Cache-Control'], /max-age=60/);

  const invalid = createResponse();
  await handler({ query: { q: { $ne: '' } } }, invalid);
  assert.equal(invalid.statusCode, 400);
});

test('makale API veritabanı hatasında 500, bağlantı hazır değilse 503 döner', async () => {
  const originalError = console.error;
  console.error = () => {};
  try {
    const failing = createArticleService({
      getCollection: async () => { throw new Error('boom'); }
    });
    const notReady = createArticleService({
      getCollection: async () => { throw new Error('DB not ready in time'); }
    });

    const failingApp = createFakeApp();
    registerContentRoutes(failingApp, { articleService: failing });
    const failingResponse = createResponse();
    await failingApp.routes.get('/api/articles')({ query: { category: 'Kader' } }, failingResponse);
    assert.equal(failingResponse.statusCode, 500);

    const notReadyApp = createFakeApp();
    registerContentRoutes(notReadyApp, { articleService: notReady });
    const notReadyResponse = createResponse();
    await notReadyApp.routes.get('/api/articles/preview')({ query: {} }, notReadyResponse);
    assert.equal(notReadyResponse.statusCode, 503);
  } finally {
    console.error = originalError;
  }
});

test('günün makalesi gün boyu aynıdır, Türkiye gece yarısında değişir ve bütün makaleler bitmeden tekrarlanmaz', async () => {
  for (const total of [1, 2, 3, 4, 6, 10, 273]) {
    const seen = new Set(Array.from({ length: total }, (_, day) => dailyArticleIndex(total, 20000 + day)));
    assert.equal(seen.size, total, String(total));
  }

  const documents = Array.from({ length: 5 }, (_, index) => ({
    _id: `d${index}`, slug: `makale-${index}`, title: `Makale ${index}`, category: 'Kader', reading_minutes: 2, content: ['Metin']
  }));
  const collection = {
    find: () => ({ sort() { return this; }, limit() { return this; }, toArray: async () => documents }),
    findOne: async ({ slug }) => documents.find(document => document.slug === slug) || null
  };
  let time = Date.parse('2026-12-29T00:00:00+03:00');
  const service = createArticleService({ getCollection: async () => collection, now: () => time });
  const first = (await service.getDailyArticle()).slug;
  time = Date.parse('2026-12-29T23:59:00+03:00');
  documents.push({ ...documents[0], _id: 'd9', slug: 'makale-9' });
  assert.equal((await service.getDailyArticle()).slug, first);
  documents.pop();
  time = Date.parse('2026-12-30T00:00:00+03:00');
  assert.notEqual((await service.getDailyArticle()).slug, first);

  const app = createFakeApp();
  registerContentRoutes(app, { articleService: service });
  const paths = [...app.routes.keys()];
  assert.ok(paths.indexOf('/api/articles/daily') < paths.indexOf('/api/articles/:key'));
  const response = createResponse();
  await app.routes.get('/api/articles/daily')({}, response);
  assert.deepEqual(response.body.article.content, ['Metin']);
  assert.equal(response.headers['Cache-Control'], 'no-cache');
});
