'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  baseArticleSlug,
  decodeHtmlEntities,
  estimateReadingMinutes,
  htmlToParagraphs,
  imageSizeVariant,
  isArticleSlug,
  normalizeParagraphs,
  sourceSlugFromUrl
} = require('../../../src/server/modules/content/article-content');
const {
  createArticleService,
  normalizeArticleKey
} = require('../../../src/server/modules/content/article.service');
const { registerContentRoutes } = require('../../../src/server/modules/content/content.routes');

const OBJECT_ID = '68eaeee11cda4f13aa6888cd';

function makeDocument(overrides = {}) {
  return {
    _id: OBJECT_ID,
    slug: 'inkar-mumkun-mu',
    title: 'İnkâr Mümkün mü?',
    text: 'Kısa özet',
    category: 'Think It',
    category_url: 'https://example.com/category/think-it/',
    image_url: 'https://example.com/289-1024x1024.png',
    destination_url: 'https://example.com/inkar-mumkun-mu-2/',
    date: '21 Aralık 2022',
    reading_minutes: 3,
    content: ['Birinci paragraf.', 'İkinci\nsatır.'],
    ...overrides
  };
}

function createDetailCollection(documents) {
  const calls = { findOne: [], find: [] };
  const matches = (document, filter) => {
    if (filter.$or) return filter.$or.some(part => matches(document, part));
    if ('slug' in filter) return document.slug === filter.slug;
    if ('_id' in filter) return String(document._id) === String(filter._id);
    if (filter.reading_minutes) return Number(document.reading_minutes) > 0;
    return true;
  };
  return {
    calls,
    async findOne(filter, options) {
      calls.findOne.push({ filter, options });
      return documents.find(document => matches(document, filter)) || null;
    },
    find(filter, options) {
      calls.find.push({ filter, options });
      let sortOrder = null;
      return {
        sort(order) {
          sortOrder = order;
          return this;
        },
        limit() {
          return this;
        },
        async toArray() {
          const list = documents.filter(document => matches(document, filter));
          if (sortOrder?.category) list.sort((a, b) => a.category.localeCompare(b.category) || String(a._id).localeCompare(String(b._id)));
          return list;
        }
      };
    }
  };
}

function createFakeApp() {
  const routes = new Map();
  const order = [];
  return {
    routes,
    order,
    get(routePath, ...handlers) {
      routes.set(routePath, handlers.at(-1));
      order.push(routePath);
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

test('WordPress içeriği HTML taşımayan düz paragraf dizisine çevrilir', () => {
  const html = '<p>&#8220;Herkes cahildir&#8221; der.\nİkinci cümle&#8230;</p>\n'
    + '<p class="wp-block-paragraph"></p>\n'
    + '<p>Satır bir<br />\nsatır <strong>iki</strong> &amp; üç</p>'
    + '<script>alert(1)</script><p>Son <a href="javascript:x">bağlantı</a></p>';
  assert.deepEqual(htmlToParagraphs(html), [
    '“Herkes cahildir” der. İkinci cümle…',
    'Satır bir\nsatır iki & üç',
    'Son bağlantı'
  ]);
  assert.deepEqual(htmlToParagraphs(''), []);
  assert.equal(decodeHtmlEntities('a&nbsp;b &#x27;c&#39; &bilinmeyen; &#0;'), "a b 'c' &bilinmeyen; ");
  // Veritabanından gelen değer yine süzülür: yalnız boş olmayan metinler.
  assert.deepEqual(normalizeParagraphs(['  a ', '', 3, null, 'b']), ['a', 'b']);
  assert.deepEqual(normalizeParagraphs('metin'), []);
});

test('okuma süresi dakikada 200 sözcükle hesaplanır, en az 1 dakikadır', () => {
  assert.equal(estimateReadingMinutes([]), 0);
  assert.equal(estimateReadingMinutes(['bir iki üç']), 1);
  assert.equal(estimateReadingMinutes(['söz '.repeat(700)]), 4);
});

test('makale kısa adı kaynak adresten türetilir, WordPress kopya eki atılır', () => {
  assert.equal(sourceSlugFromUrl('https://www.ateizmfikri.com/inkar-mumkun-mu-2/'), 'inkar-mumkun-mu-2');
  assert.equal(sourceSlugFromUrl('geçersiz'), '');
  assert.equal(baseArticleSlug('inkar-mumkun-mu-2'), 'inkar-mumkun-mu');
  assert.equal(baseArticleSlug('insanin-yaratilis-gayesi-5'), 'insanin-yaratilis-gayesi');
  assert.ok(isArticleSlug('inkar-mumkun-mu'));
  assert.ok(!isArticleSlug('Inkar'));
  assert.ok(!isArticleSlug('a--b'));
  assert.ok(!isArticleSlug({ $ne: '' }));
  assert.equal(imageSizeVariant('https://x/289-1024x1024.png', 600), 'https://x/289-600x600.png');
  assert.equal(imageSizeVariant('https://x/289.png', 600), '');
});

test('makale anahtarı yalnız kısa ad ya da 24 haneli kimlik olarak kabul edilir', () => {
  assert.equal(normalizeArticleKey(' Inkar-Mumkun-Mu '), 'inkar-mumkun-mu');
  assert.equal(normalizeArticleKey(OBJECT_ID), OBJECT_ID);
  assert.equal(normalizeArticleKey('../etc'), null);
  assert.equal(normalizeArticleKey({ $ne: '' }), null);
  assert.equal(normalizeArticleKey(''), null);
});

test('okuma sayfası makaleyi kısa adla ya da kimlikle tam metniyle döner', async () => {
  const collection = createDetailCollection([
    makeDocument(),
    makeDocument({ _id: '68eaeee11cda4f13aa6888ce', slug: 'metinsiz', reading_minutes: 0, content: undefined })
  ]);
  const service = createArticleService({ getCollection: async () => collection });

  const bySlug = await service.getArticle('inkar-mumkun-mu');
  assert.deepEqual(bySlug.content, ['Birinci paragraf.', 'İkinci\nsatır.']);
  assert.equal(bySlug.image_url, 'https://example.com/289-1024x1024.png');
  assert.equal('cover_url' in bySlug, false);
  assert.equal(bySlug.reading_minutes, 3);
  assert.deepEqual(collection.calls.findOne[0].filter, { slug: 'inkar-mumkun-mu' });
  assert.equal(collection.calls.findOne[0].options.projection.content, 1);

  const byId = await service.getArticle(OBJECT_ID);
  assert.equal(byId.slug, 'inkar-mumkun-mu');

  assert.equal(await service.getArticle('metinsiz'), false);
  assert.equal(await service.getArticle('yok-boyle-makale'), false);
  assert.equal(await service.getArticle('<script>'), null);
});

test('internetsiz paket yalnız metni hazır makaleleri kategori sırasıyla döner ve önbelleğe alınır', async () => {
  let time = 1000;
  const collection = createDetailCollection([
    makeDocument({ _id: 'b', category: 'Kader', slug: 'kader-1' }),
    makeDocument({ _id: 'a', category: 'Evrim', slug: 'evrim-1' }),
    makeDocument({ _id: 'c', category: 'Evrim', slug: 'evrim-0', reading_minutes: 0 })
  ]);
  const service = createArticleService({ getCollection: async () => collection, now: () => time });

  const bundle = await service.listOfflineArticles();
  assert.deepEqual(bundle.articles.map(article => article.slug), ['evrim-1', 'kader-1']);
  assert.equal(bundle.total, 2);
  assert.ok(bundle.articles.every(article => article.content.length > 0));

  await service.listOfflineArticles();
  assert.equal(collection.calls.find.length, 1);
  time += 61 * 1000;
  await service.listOfflineArticles();
  assert.equal(collection.calls.find.length, 2);
});

test('makale okuma rotaları 200/400/404 döner ve sabit yollardan sonra kaydedilir', async () => {
  const service = createArticleService({ getCollection: async () => createDetailCollection([makeDocument()]) });
  const app = createFakeApp();
  registerContentRoutes(app, { articleService: service });

  // Express kayıt sırasına göre eşler: `/:key` preview/search/offline yollarını yutmamalı.
  const detailIndex = app.order.indexOf('/api/articles/:key');
  assert.ok(detailIndex > app.order.indexOf('/api/articles/preview'));
  assert.ok(detailIndex > app.order.indexOf('/api/articles/search'));
  assert.ok(detailIndex > app.order.indexOf('/api/articles/offline'));

  const handler = app.routes.get('/api/articles/:key');
  const ok = createResponse();
  await handler({ params: { key: 'inkar-mumkun-mu' } }, ok);
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.body.article.title, 'İnkâr Mümkün mü?');

  const missing = createResponse();
  await handler({ params: { key: 'yok' } }, missing);
  assert.equal(missing.statusCode, 404);

  const invalid = createResponse();
  await handler({ params: { key: 'a b' } }, invalid);
  assert.equal(invalid.statusCode, 400);

  const offline = createResponse();
  await app.routes.get('/api/articles/offline')({ query: {} }, offline);
  assert.equal(offline.statusCode, 200);
  assert.equal(offline.body.articles.length, 1);
});
