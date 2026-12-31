'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  MAX_SECTIONS_PER_REQUEST,
  createBookService,
  normalizePositiveInt,
  normalizeSlug
} = require('../../../src/server/modules/books/book.service');
const { registerBookRoutes } = require('../../../src/server/modules/books/book.routes');
const { parseEntries, buildGlossary } = require('../../../scripts/import-risale-glossary');

const BOOKS = [
  {
    slug: 'sozler', title: 'Sözler', kind: 'risale', order: 1, unit: 'sayfa', firstPage: 4, lastPage: 30,
    pageCount: 27, contentVersion: 'v-soz', toc: [{ level: 1, title: 'Birinci Söz', page: 6 }],
    sources: [{ key: 'edition', attribution: 'Örnek baskı' }]
  },
  {
    slug: 'mealli-kuran-i-kerim', title: "Mealli Kur'an-ı Kerim", kind: 'kuran', unit: 'sure',
    contentOf: 'kuran-i-kerim', defaultView: 'meal', sectionCount: 114, contentVersion: 'v-kuran',
    sources: [{ key: 'text', attribution: 'Örnek metin', notice: 'uzun telif notu' }]
  },
  {
    slug: 'kuran-i-kerim', title: "Kur'an-ı Kerim", kind: 'kuran', unit: 'sure', defaultView: 'arapca',
    sectionCount: 114, contentVersion: 'v-kuran', toc: [{ index: 1, title: 'Fâtiha' }],
    juzs: [{ index: 1, sure: 1, ayet: 1, page: 1 }],
    sources: [{ key: 'text', attribution: 'Örnek metin', notice: 'uzun telif notu' }]
  }
];

const SECTIONS = [
  ...Array.from({ length: 27 }, (_, i) => ({ book: 'sozler', index: i + 4, blocks: [{ t: 'p', text: `s${i + 4}` }] })),
  ...Array.from({ length: 114 }, (_, i) => ({ book: 'kuran-i-kerim', index: i + 1, ayat: [] }))
];

function matches(document, filter) {
  return Object.entries(filter).every(([key, condition]) => {
    if (condition && typeof condition === 'object') {
      return document[key] >= condition.$gte && document[key] <= condition.$lte;
    }
    return document[key] === condition;
  });
}

function createFakeDb() {
  const calls = { books: 0, sections: [] };
  const collections = {
    books: {
      find() {
        calls.books += 1;
        return { toArray: async () => BOOKS.map(book => ({ ...book })) };
      }
    },
    book_sections: {
      async findOne({ book, index }, { projection }) {
        assert.equal(book, 'kuran-i-kerim');
        const { from, to } = projection.tafsir.$elemMatch;
        assert.equal(from.$lte, to.$gte);
        const tafsir = [{ from: 2, to: 4, paragraphs: ['Ortak açıklama'] }];
        return index === 1 ? { tafsir: tafsir.filter(item => item.from <= from.$lte && item.to >= to.$gte) } : null;
      },
      find(filter, options) {
        calls.sections.push({ filter, projection: options.projection });
        const result = SECTIONS.filter(section => matches(section, filter)).map(({ book: _book, ...rest }) => rest);
        return { sort: () => ({ toArray: async () => result }) };
      }
    }
  };
  return { calls, getCollection: async name => collections[name] };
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

test('kitap kimliği ve sayı sorguları yalnız düz değer kabul eder', () => {
  assert.equal(normalizeSlug('sozler'), 'sozler');
  assert.equal(normalizeSlug('Sözler'), null);
  assert.equal(normalizeSlug({ $ne: 'x' }), null);
  assert.equal(normalizePositiveInt(undefined, 4), 4);
  assert.equal(normalizePositiveInt('12', 4), 12);
  assert.equal(normalizePositiveInt('0', 4), null);
  assert.equal(normalizePositiveInt('1.5', 4), null);
  assert.equal(normalizePositiveInt(['3'], 4), null);
});

test('Risale aktarımı boş, bozuk veya yinelenen maddeleri reddeder, sürüm ve lisansı korur', () => {
  for (const input of ['', 'kelime|كلمه|', 'a|latin|anlam', 'a||anlam', 'a|  |anlam', 'a|١٢|anlam', 'a|َ|anlam',
    'şey|شيء|bir\nŞEY|شيء|iki', 'baş|باش|bir|eski\neski|اسكي|iki',
    'iki kelime|ايكي كلمه|örnek', 'ehl-i  iman|اهل ايمان|örnek', 'ehl-x iman|اهل ايمان|örnek',
    'ehl-i iman|اهل ايمان|bir\nEhl-i İman|اهل ايمان|iki']) {
    assert.throws(() => parseEntries(input));
  }
  const data = buildGlossary();
  assert.equal(data.contentVersion, buildGlossary().contentVersion);
  assert.ok(data.entries.length > 4000);
  assert.ok(data.entries.some(entry => entry.word === 'ehl-i iman'));
  assert.match(data.source.frequencySource.url, /Risale-i-Nur-Kelime-Frekans/);
  assert.match(data.source.licenseText, /Apache License/);
});

test('Risale lügati ayrı koleksiyondan gelir, eksikse saklanmaz ve sürüm yenilenebilir', async () => {
  const app = createFakeApp();
  let calls = 0;
  let data;
  let passages;
  const service = createBookService({ getCollection: async name => {
    assert.equal(name, 'book_glossaries');
    return { async findOne(filter, { projection }) {
      assert.ok(['risale', 'risale-ibare'].includes(filter._id));
      assert.equal(projection._id, 0);
      if (filter._id === 'risale-ibare') return passages;
      calls++;
      return data;
    } };
  } });
  registerBookRoutes(app, { bookService: service });
  const route = app.routes.get('/api/books/glossary/risale');
  const missing = await route({}, createResponse());
  assert.equal(missing.statusCode, 404);
  assert.equal(missing.headers['Cache-Control'], 'no-store');
  data = { contentVersion: 'v1', entries: [{ word: 'teâvün', definition: 'Yardımlaşma.' }] };
  const result = await route({}, createResponse());
  assert.deepEqual(result.body, { success: true, ...data });
  assert.equal(result.headers['Cache-Control'], 'public, max-age=300');
  data = { ...data, contentVersion: 'v2' };
  assert.equal((await service.getRisaleGlossary()).contentVersion, 'v1');
  assert.equal(calls, 2);
  service.clearCache();
  assert.equal((await service.getRisaleGlossary()).contentVersion, 'v2');
  // Arapça ibare paketi aynı yanıta eklenir; sürümü lügatin sürümünü de değiştirir.
  passages = { contentVersion: 'p1', entries: [{ key: 'بسمله', ref: [1, 1, 1] }], ayat: { '1:1': 'Meal.' }, sures: { 1: 'Fâtiha' } };
  service.clearCache();
  const merged = await service.getRisaleGlossary();
  assert.equal(merged.contentVersion, 'v2.p1');
  assert.deepEqual(merged.passages, passages);
  assert.deepEqual(merged.entries, data.entries);
  passages = { contentVersion: 'p2', entries: [] };
  service.clearCache();
  assert.equal((await service.getRisaleGlossary()).passages, undefined);
});

test('liste: Kur\'an önce, bağlı kitap kaynağından sonra; içindekiler ve telif notu taşınmaz', async () => {
  const service = createBookService(createFakeDb());
  const books = await service.listBooks();
  assert.deepEqual(books.map(book => book.slug), ['kuran-i-kerim', 'mealli-kuran-i-kerim', 'sozler']);
  assert.equal(books[0].toc, undefined);
  assert.deepEqual(books[0].attribution, ['Örnek metin']);
});

test('liste: evrad kitapları Tesbihat ile Risale arasında, kendi sırasıyla durur', async () => {
  const books = [
    { slug: 'sozler', title: 'Sözler', kind: 'risale', order: 1 },
    { slug: 'hizbul-kuran', title: "Hizbü'l-Kur'an", kind: 'evrad', order: 3 },
    { slug: 'mealli-hizbul-hakaik', title: "Mealli Hizbü'l-Hakaik", kind: 'evrad', order: 2, contentOf: 'hizbul-hakaik' },
    { slug: 'hizbul-hakaik', title: "Hizbü'l-Hakaik", kind: 'evrad', order: 1 },
    { slug: 'tesbihat', title: 'Tesbihat', kind: 'tesbihat' }
  ];
  const service = createBookService({ getCollection: async () => ({ find: () => ({ toArray: async () => books }) }) });
  assert.deepEqual((await service.listBooks()).map(book => book.slug),
    ['tesbihat', 'hizbul-hakaik', 'mealli-hizbul-hakaik', 'hizbul-kuran', 'sozler']);
});

test('kitap: Mealli Kur\'an, Kur\'an\'ın içindekileri ve cüzleriyle döner; liste önbelleklenir', async () => {
  const db = createFakeDb();
  const service = createBookService(db);
  const book = await service.getBook('mealli-kuran-i-kerim');
  assert.equal(book.defaultView, 'meal');
  assert.deepEqual(book.toc, [{ index: 1, title: 'Fâtiha' }]);
  assert.equal(book.juzs.length, 1);
  assert.equal(book.sources[0].notice, undefined);
  assert.equal(await service.getBook('yok'), null);
  assert.equal(db.calls.books, 1);
});

test('bölümler: Risale sayfaları basılı aralıkta, sınırda önceki/sonraki doğru', async () => {
  const service = createBookService(createFakeDb());
  const first = await service.getSections('sozler', {});
  assert.deepEqual([first.from, first.to, first.previous, first.next], [4, 4, null, 5]);
  const last = await service.getSections('sozler', { from: '28', count: '5' });
  assert.deepEqual([last.from, last.to, last.previous, last.next], [28, 30, 27, null]);
  assert.deepEqual(last.sections.map(section => section.index), [28, 29, 30]);
  assert.equal(await service.getSections('sozler', { from: '3' }), null);
  assert.deepEqual(await service.getSections('sozler', { from: 'abc' }), { error: 'invalid' });
});

test('bölümler: Mealli Kur\'an Kur\'an surelerini okur, tek istekte en fazla 20 bölüm', async () => {
  const db = createFakeDb();
  const service = createBookService(db);
  const result = await service.getSections('mealli-kuran-i-kerim', { from: '1', count: '50' });
  assert.equal(result.book, 'mealli-kuran-i-kerim');
  assert.equal(result.contentVersion, 'v-kuran');
  assert.equal(result.sections.length, MAX_SECTIONS_PER_REQUEST);
  assert.equal(db.calls.sections[0].filter.book, 'kuran-i-kerim');
  assert.equal(db.calls.sections[0].projection._id, 0);
  assert.equal(db.calls.sections[0].projection.tafsir, 0);
});

test('ayet tefsiri her iki Kur’an kitabında da yalnızca seçilen aralığı döndürür', async () => {
  const app = createFakeApp();
  registerBookRoutes(app, { bookService: createBookService(createFakeDb()) });
  const route = app.routes.get('/api/books/:slug/tafsir/:sure/:ayah');
  for (const slug of ['kuran-i-kerim', 'mealli-kuran-i-kerim']) {
    for (const ayah of ['2', '3', '4']) {
      const res = createResponse();
      await route({ params: { slug, sure: '1', ayah } }, res);
      assert.deepEqual(res.body.tafsir, { from: 2, to: 4, paragraphs: ['Ortak açıklama'] });
    }
  }
  for (const [slug, sure, ayah, code] of [
    ['sozler', '1', '2', 404], ['kuran-i-kerim', '1', '5', 404],
    ['kuran-i-kerim', '0', '2', 400], ['kuran-i-kerim', '1', 'x', 400]
  ]) {
    const res = createResponse();
    await route({ params: { slug, sure, ayah } }, res);
    assert.equal(res.statusCode, code);
  }
});

test('rotalar: liste, kitap ve bölüm yanıtları; bulunamayan 404, bozuk istek 400', async () => {
  const app = createFakeApp();
  registerBookRoutes(app, { bookService: createBookService(createFakeDb()) });

  const list = createResponse();
  await app.routes.get('/api/books')({}, list);
  assert.equal(list.body.books.length, 3);
  assert.equal(list.headers['Cache-Control'], 'public, max-age=300');

  const book = createResponse();
  await app.routes.get('/api/books/:slug')({ params: { slug: 'sozler' } }, book);
  assert.equal(book.body.book.toc.length, 1);

  const missing = createResponse();
  await app.routes.get('/api/books/:slug')({ params: { slug: 'yok' } }, missing);
  assert.equal(missing.statusCode, 404);

  const sections = createResponse();
  await app.routes.get('/api/books/:slug/sections')({ params: { slug: 'sozler' }, query: { from: '6', count: '2' } }, sections);
  assert.deepEqual(sections.body.sections.map(section => section.index), [6, 7]);

  const invalid = createResponse();
  await app.routes.get('/api/books/:slug/sections')({ params: { slug: 'sozler' }, query: { count: '-1' } }, invalid);
  assert.equal(invalid.statusCode, 400);
});

test('rotalar: veritabanı hazır değilse 503', async () => {
  const app = createFakeApp();
  registerBookRoutes(app, {
    bookService: { listBooks: async () => { throw new Error('DB not ready in time'); } }
  });
  const res = createResponse();
  await app.routes.get('/api/books')({}, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.headers['Cache-Control'], 'no-store');
});

test('paket: aynı bölümleri paylaşan kitaplar birlikte gelir; sürüm aynıyken bellekten verilir', async () => {
  const db = createFakeDb();
  const service = createBookService(db);
  const bookPackage = await service.getPackage('mealli-kuran-i-kerim');
  assert.equal(bookPackage.base, 'kuran-i-kerim');
  assert.deepEqual(bookPackage.books.map(book => book.slug), ['kuran-i-kerim', 'mealli-kuran-i-kerim']);
  assert.equal(bookPackage.sections.length, 114);
  assert.equal(bookPackage.books[1].toc.length, 1);
  await service.getPackage('kuran-i-kerim');
  assert.equal(db.calls.sections.length, 1);
  assert.equal(await service.getPackage('yok'), null);
});

test('rotalar: paket yanıtı açılmış boyutu X-Package-Size başlığıyla bildirir', async () => {
  const app = createFakeApp();
  registerBookRoutes(app, { bookService: createBookService(createFakeDb()) });
  const res = createResponse();
  res.send = function send(body) {
    this.body = body;
    return this;
  };
  await app.routes.get('/api/books/:slug/package')({ params: { slug: 'sozler' } }, res);
  const data = JSON.parse(res.body);
  assert.equal(data.success, true);
  assert.equal(data.sections.length, 27);
  assert.equal(res.headers['X-Package-Size'], String(Buffer.byteLength(res.body)));
});

test('paket: yanıt gövdesi aynı sürüm için bir kez serileştirilir', async () => {
  const db = createFakeDb();
  const service = createBookService(db);
  const first = await service.getPackageBody('sozler');
  assert.equal(first.size, Buffer.byteLength(first.text));
  assert.equal(await service.getPackageBody('sozler'), first);
  assert.equal(db.calls.sections.length, 1);
  assert.equal(await service.getPackageBody('yok'), null);
});
