'use strict';

// public/offline-worker.js'in kitap indirme/internetsiz okuma davranışı: işçi sahte `caches` ve `fetch`
// ile bir vm bağlamında çalıştırılır.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const WORKER_SOURCE = fs.readFileSync(path.join(__dirname, '../../../public/offline-worker.js'), 'utf8');
const ORIGIN = 'https://rotakip.net';
const GLOSSARY = '/api/books/glossary/risale';

function createCacheStorage() {
  const stores = new Map();
  const keyOf = key => new URL(typeof key === 'string' ? key : key.url, ORIGIN).href;
  const open = name => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    return {
      async match(key) {
        const response = store.get(keyOf(key));
        return response ? response.clone() : undefined;
      },
      async put(key, response) {
        store.set(keyOf(key), response.clone());
      },
      async delete(key) {
        return store.delete(keyOf(key));
      },
      async keys() {
        return [...store.keys()].map(url => ({ url }));
      }
    };
  };
  return {
    stores,
    async open(name) {
      return open(name);
    },
    async match(key) {
      for (const name of stores.keys()) {
        const found = await open(name).match(key);
        if (found) return found;
      }
      return undefined;
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name) {
      return stores.delete(name);
    }
  };
}

function makePackage(version) {
  return {
    success: true,
    base: 'kuran-i-kerim',
    contentVersion: version,
    books: [
      { slug: 'kuran-i-kerim', title: "Kur'an-ı Kerim", kind: 'kuran', unit: 'sure', sectionCount: 3, contentVersion: version },
      { slug: 'mealli-kuran-i-kerim', title: "Mealli Kur'an-ı Kerim", kind: 'kuran', unit: 'sure', sectionCount: 3, contentOf: 'kuran-i-kerim', contentVersion: version }
    ],
    sections: [1, 2, 3].map(index => ({
      index, title: `Sure ${index}`, ayat: [{ n: 1, ar: 'x', meal: `${version}-${index}` }],
      tafsir: [{ from: 1, to: 3, paragraphs: [`Tefsir ${index}`] }]
    }))
  };
}

const RISALE_BOOKS = [
  { slug: 'sozler', title: 'Sözler', kind: 'risale', unit: 'sayfa', firstPage: 1, lastPage: 1, contentVersion: 'v1' },
  { slug: 'mektubat', title: 'Mektubat', kind: 'risale', unit: 'sayfa', firstPage: 1, lastPage: 1, contentVersion: 'v1' }
];
const CEVSEN_BOOK = {
  slug: 'cevsen-i-kebir', title: 'Cevşen-i Kebîr', kind: 'cevsen', unit: 'bab', firstPage: 1, lastPage: 101,
  sectionCount: 101, contentVersion: 'v1'
};
const MEALLI_CEVSEN = {
  ...CEVSEN_BOOK, slug: 'mealli-cevsen-i-kebir', title: 'Mealli Cevşen-i Kebîr', contentOf: 'cevsen-i-kebir', defaultView: 'meal'
};
const PRAYER_BOOKS = [
  { slug: 'tesbihat', kind: 'tesbihat', unit: 'vakit', title: 'Tesbihat', sectionCount: 5, contentVersion: 'v1' },
  { slug: 'celcelutiye', kind: 'evrad', unit: 'bab', title: 'Celcelûtiye', sectionCount: 13, contentVersion: 'v1' }
];

function loadWorker() {
  const listeners = {};
  const fetchLog = [];
  const state = { online: true, packageVersion: 'v1', listVersion: 'v1', failPath: null };
  const cacheStorage = createCacheStorage();

  async function fakeFetch(input) {
    const url = new URL(typeof input === 'string' ? input : input.url, ORIGIN);
    fetchLog.push(url.pathname + url.search);
    if (!state.online) throw new TypeError('Failed to fetch');
    if (url.pathname === state.failPath) return new Response(null, { status: 503 });
    if (url.pathname === GLOSSARY) {
      return Response.json({
        success: true, contentVersion: state.glossaryVersion || 'v1',
        entries: state.invalidGlossary ? [{}] : [{ word: 'teâvün', definition: 'Yardımlaşma.' }]
      });
    }
    if (url.pathname === '/api/books/kuran-i-kerim/package' || url.pathname === '/api/books/mealli-kuran-i-kerim/package') {
      const body = JSON.stringify(makePackage(state.packageVersion));
      return new Response(body, { headers: { 'X-Package-Size': String(Buffer.byteLength(body)) } });
    }
    const single = [...RISALE_BOOKS, ...PRAYER_BOOKS].find(book => `/api/books/${book.slug}/package` === url.pathname);
    if (single) {
      const sections = Array.from({ length: single.sectionCount || single.lastPage }, (_, i) => ({ index: i + 1, text: single.title }));
      if (single.kind === 'risale') {
        sections[0].blocks = [{ t: 'p', text: 'Metin. Açıklama.' }];
        sections[0].risaleLayout = { 0: { notes: [{ start: 7, end: 16, label: '1', text: 'Açıklama.' }] } };
      }
      return Response.json({ success: true, base: single.slug, contentVersion: single.contentVersion, books: [single], sections });
    }
    if (url.pathname === '/api/books/cevsen-i-kebir/package') {
      return Response.json({
        success: true, base: CEVSEN_BOOK.slug, contentVersion: CEVSEN_BOOK.contentVersion, books: [CEVSEN_BOOK, ...(state.mealliCevsen ? [MEALLI_CEVSEN] : [])],
        sections: [{ index: 101, blocks: [{ t: 'cevsen-line', arabic: 'نص', transliteration: 'Okunuş', translation: 'Kapanış Duası' }] }]
      });
    }
    if (url.pathname === '/api/books') {
      return Response.json({ success: true, books: [...makePackage(state.listVersion).books, ...RISALE_BOOKS, CEVSEN_BOOK, ...(state.mealliCevsen ? [MEALLI_CEVSEN] : []), ...PRAYER_BOOKS] });
    }
    if (url.pathname === '/api/articles/offline') {
      return Response.json({ success: true, articles: [
        { slug: 'makale-a', title: 'Makale A', category: 'Think It', content: ['Tam metin'], image_url: '/images/articles/makale-a.webp' },
        { slug: 'makale-b', title: 'Makale B', category: 'Think It', content: ['İkinci metin'], image_url: '/images/articles/makale-b.webp' }
      ] });
    }
    return Response.json({ success: true, from: 'network', path: url.pathname });
  }

  const context = {
    self: {
      location: { origin: ORIGIN },
      addEventListener(type, handler) {
        listeners[type] = handler;
      },
      skipWaiting() {},
      clients: { claim: async () => {} }
    },
    caches: cacheStorage,
    fetch: fakeFetch,
    Response,
    Request,
    URL,
    TextDecoder,
    TextEncoder,
    Intl,
    console: { log() {}, warn() {}, error() {} },
    setTimeout,
    clearTimeout,
    Promise,
    Date,
    JSON,
    Map,
    Set,
    Number,
    String,
    Object,
    Array,
    Uint8Array,
    Error,
    TypeError
  };
  vm.createContext(context);
  vm.runInContext(WORKER_SOURCE, context);

  async function message(data) {
    const replies = [];
    let waiting = null;
    listeners.message({
      data,
      ports: [{ postMessage: reply => replies.push(reply) }],
      waitUntil(promise) {
        waiting = promise;
      }
    });
    await waiting;
    return replies;
  }

  async function request(pathWithQuery) {
    let responsePromise = null;
    listeners.fetch({
      request: new Request(`${ORIGIN}${pathWithQuery}`),
      respondWith(promise) {
        responsePromise = promise;
      }
    });
    assert.ok(responsePromise, `${pathWithQuery} işçi tarafından yakalanmalı`);
    return (await responsePromise).json();
  }

  return { context, fetchLog, message, request, state, cacheStorage };
}

test('işçi: indirilen kitap internetsiz paketten okunur; Kur\'an ile Mealli Kur\'an birlikte iner', async () => {
  const worker = loadWorker();
  const replies = await worker.message({ type: 'book-download', slug: 'mealli-kuran-i-kerim' });
  const result = replies.at(-1);
  assert.equal(result.type, 'result');
  assert.equal(result.ok, true);
  assert.deepEqual(Object.keys(result.books).sort(), ['kuran-i-kerim', 'mealli-kuran-i-kerim']);
  assert.ok(replies.some(reply => reply.type === 'progress' && reply.total > 0));
  assert.ok(worker.cacheStorage.stores.has('rotakip-books-v1'));

  worker.state.online = false;
  const sections = await worker.request('/api/books/kuran-i-kerim/sections?from=2&count=5');
  assert.deepEqual(
    { from: sections.from, to: sections.to, previous: sections.previous, next: sections.next },
    { from: 2, to: 3, previous: 1, next: null }
  );
  assert.deepEqual(sections.sections.map(section => section.index), [2, 3]);
  const book = await worker.request('/api/books/mealli-kuran-i-kerim');
  assert.equal(book.book.contentOf, 'kuran-i-kerim');
  assert.ok(!worker.fetchLog.some(entry => entry.startsWith('/api/books/kuran-i-kerim/sections')));
});

test('işçi: kaldırılan kitap paketten değil ağdan istenir; liste boşalır', async () => {
  const worker = loadWorker();
  await worker.message({ type: 'book-download', slug: 'kuran-i-kerim' });
  const removed = (await worker.message({ type: 'book-remove', slug: 'mealli-kuran-i-kerim' })).at(-1);
  assert.deepEqual(removed.books, {});
  const listed = (await worker.message({ type: 'book-list' })).at(-1);
  assert.deepEqual(listed.books, {});
  const sections = await worker.request('/api/books/kuran-i-kerim/sections?from=1');
  assert.equal(sections.from, 'network');
});

test('işçi: sunucudaki sürüm değişince indirilen kitap yeniden iner, aynıysa inmez', async () => {
  const worker = loadWorker();
  await worker.message({ type: 'book-download', slug: 'kuran-i-kerim' });
  const downloads = () => worker.fetchLog.filter(entry => entry.endsWith('/package')).length;

  await worker.context.refreshDownloadedBooks();
  assert.equal(downloads(), 1);

  worker.state.packageVersion = 'v2';
  worker.state.listVersion = 'v2';
  await worker.context.refreshDownloadedBooks();
  assert.equal(downloads(), 2);
  worker.state.online = false;
  const sections = await worker.request('/api/books/kuran-i-kerim/sections?from=1');
  assert.equal(sections.contentVersion, 'v2');
  assert.equal(sections.sections[0].ayat[0].meal, 'v2-1');
});

test('işçi: bozuk sayfa sorgusu paketten yanıtlanmaz, bilinmeyen kitap isteği hata döner', async () => {
  const worker = loadWorker();
  await worker.message({ type: 'book-download', slug: 'kuran-i-kerim' });
  const invalid = await worker.request('/api/books/kuran-i-kerim/sections?from=99');
  assert.equal(invalid.from, 'network');
  const unknown = (await worker.message({ type: 'book-unknown' })).at(-1);
  assert.equal(unknown.ok, false);
  const badSlug = (await worker.message({ type: 'book-download', slug: '../x' })).at(-1);
  assert.equal(badSlug.ok, false);
});

test('işçi: Kur’an koleksiyonu Cevşen, Tesbihat, evrad ve tefsiri de indirir, Risale kaldığı yerden tamamlanır', async () => {
  const worker = loadWorker();
  const download = collection => worker.message({ type: 'book-download-collection', collection });
  const list = async () => (await worker.message({ type: 'book-list' })).at(-1).books;
  assert.equal((await download('kuran')).at(-1).ok, true);
  assert.deepEqual(worker.fetchLog.filter(url => url.endsWith('/package')), [
    '/api/books/kuran-i-kerim/package', '/api/books/cevsen-i-kebir/package',
    '/api/books/tesbihat/package', '/api/books/celcelutiye/package'
  ]);

  worker.state.failPath = '/api/books/mektubat/package';
  assert.equal((await download('risale')).at(-1).ok, false);
  assert.ok((await list()).sozler);
  assert.ok(!(await list()).mektubat);
  worker.state.failPath = null;
  assert.equal((await download('risale')).at(-1).ok, true);
  assert.equal(worker.fetchLog.filter(url => url === '/api/books/sozler/package').length, 1);

  worker.state.online = false;
  const book = await worker.request('/api/books/mektubat/sections?from=1');
  assert.equal(book.sections[0].text, 'Mektubat');
  assert.equal(book.sections[0].risaleLayout[0].notes[0].text, 'Açıklama.');
  const cevsen = await worker.request('/api/books/cevsen-i-kebir/sections?from=101');
  assert.equal(cevsen.sections[0].blocks[0].translation, 'Kapanış Duası');
  const prayer = await worker.request('/api/books/tesbihat/sections?from=5');
  assert.equal(prayer.sections[0].text, 'Tesbihat');
  assert.equal(prayer.next, null);
  for (const slug of ['kuran-i-kerim', 'mealli-kuran-i-kerim']) {
    const chapter = await worker.request(`/api/books/${slug}/sections?from=2`);
    assert.equal(chapter.sections[0].tafsir, undefined);
    const result = await worker.request(`/api/books/${slug}/tafsir/2/3`);
    assert.deepEqual(result.tafsir, { from: 1, to: 3, paragraphs: ['Tefsir 2'] });
  }
  const removed = (await worker.message({ type: 'book-remove-collection', collection: 'kuran' })).at(-1);
  // Tesbihat kendiliğinden inen kitaptır (AUTO_DOWNLOADED_BOOKS): koleksiyonla birlikte silinmez.
  assert.deepEqual(Object.keys(removed.books).sort(), ['mektubat', 'sozler', 'tesbihat']);
  await assert.rejects(worker.request('/api/books/cevsen-i-kebir/sections?from=101'), /Failed to fetch/);
});

test('işçi: indirilmiş Cevşen, paketini paylaşan Mealli Cevşen eklenince bir kez yeniden iner', async () => {
  const worker = loadWorker();
  const downloads = () => worker.fetchLog.filter(url => url === '/api/books/cevsen-i-kebir/package').length;
  await worker.message({ type: 'book-download', slug: 'cevsen-i-kebir' });
  await worker.context.refreshDownloadedBooks();
  assert.equal(downloads(), 1);
  worker.state.mealliCevsen = true;
  await worker.context.refreshDownloadedBooks();
  await worker.context.refreshDownloadedBooks();
  assert.equal(downloads(), 2);
  worker.state.online = false;
  assert.equal((await worker.request('/api/books/mealli-cevsen-i-kebir')).book.defaultView, 'meal');
  const page = await worker.request('/api/books/mealli-cevsen-i-kebir/sections?from=101');
  assert.equal(page.sections[0].blocks[0].translation, 'Kapanış Duası');
});

test('işçi: Tesbihat kitabı açılıştaki tazelemede kendiliğinden iner, bir kez iner ve internetsiz okunur', async () => {
  const worker = loadWorker();
  const tesbihatDownloads = () => worker.fetchLog.filter(url => url === '/api/books/tesbihat/package').length;
  await worker.context.ensureAutoDownloadedBooks();
  await worker.context.ensureAutoDownloadedBooks();
  assert.equal(tesbihatDownloads(), 1);
  assert.deepEqual(worker.fetchLog.filter(url => url.endsWith('/package')), ['/api/books/tesbihat/package']);

  worker.state.online = false;
  const prayer = await worker.request('/api/books/tesbihat/sections?from=2');
  assert.equal(prayer.sections[0].index, 2);
  const book = await worker.request('/api/books/tesbihat');
  assert.equal(book.book.kind, 'tesbihat');
});

test('işçi: tek lügat bütün Risalelere yeter, çevrimdışı okunur ve koleksiyonla kaldırılır', async () => {
  const worker = loadWorker();
  const download = collection => worker.message({ type: 'book-download-collection', collection });
  await download('kuran');
  assert.ok(!worker.fetchLog.includes(GLOSSARY));
  worker.state.failPath = GLOSSARY;
  assert.equal((await download('risale')).at(-1).ok, false);
  assert.ok(!worker.fetchLog.includes('/api/books/sozler/package'));
  worker.state.failPath = null;
  assert.equal((await download('risale')).at(-1).ok, true);
  worker.state.online = false;
  assert.equal((await worker.request(GLOSSARY)).entries[0].word, 'teâvün');
  assert.equal(worker.fetchLog.filter(path => path === GLOSSARY).length, 2);
  await worker.message({ type: 'book-remove-collection', collection: 'risale' });
  assert.equal(await worker.cacheStorage.match(GLOSSARY), undefined);
});

test('işçi: eski Risale indirmesine lügati ekler, bozuk güncelleme sağlam kaydı silmez', async () => {
  const worker = loadWorker();
  await worker.message({ type: 'book-download', slug: 'sozler' });
  const cache = await worker.cacheStorage.open('rotakip-books-v1');
  assert.equal(await cache.delete(GLOSSARY), true);
  await worker.context.refreshDownloadedBooks();
  assert.equal((await worker.request(GLOSSARY)).contentVersion, 'v1');
  worker.state.glossaryVersion = 'v2';
  await worker.context.refreshDownloadedBooks();
  worker.state.glossaryVersion = 'v3';
  worker.state.invalidGlossary = true;
  await worker.context.refreshDownloadedBooks();
  worker.state.online = false;
  assert.equal((await worker.request(GLOSSARY)).contentVersion, 'v2');
  assert.equal(worker.fetchLog.filter(path => path.endsWith('/package')).length, 1);
});

test('işçi: kitabı indirmeden kullanılan lügat çevrimdışı tekrar açılır ve güncellenir', async () => {
  const worker = loadWorker();
  assert.equal((await worker.request(GLOSSARY)).contentVersion, 'v1');
  worker.state.glossaryVersion = 'v2';
  await worker.context.refreshDownloadedBooks();
  worker.state.online = false;
  assert.equal((await worker.request(GLOSSARY)).contentVersion, 'v2');
  assert.deepEqual(worker.fetchLog, [GLOSSARY, GLOSSARY]);
});

test('işçi: açılışta makale paketi inmez, elle indirilen paket çevrimdışı önizleme, metin ve görsel sağlar', async () => {
  const worker = loadWorker();
  await worker.message({ type: 'warm-offline-content' });
  assert.ok(!worker.fetchLog.some(url => url.startsWith('/api/articles/') || url.startsWith('/images/articles/')));

  const download = () => worker.message({ type: 'book-download-collection', collection: 'makaleler' });
  worker.state.failPath = '/images/articles/makale-b.webp';
  assert.equal((await download()).at(-1).ok, false);
  assert.equal((await worker.message({ type: 'book-list' })).at(-1).articles, null);
  worker.state.failPath = null;
  assert.ok((await download()).at(-1).articles.bytes > 0);
  assert.equal(worker.fetchLog.filter(url => url === '/images/articles/makale-a.webp').length, 1);

  await worker.request('/api/articles/preview?perCategory=1');
  await worker.request('/api/articles?category=D%C3%BC%C5%9F%C3%BCn&offset=1&limit=1');
  worker.state.online = false;
  const preview = await worker.request('/api/articles/preview?perCategory=1');
  assert.equal(preview.categories[0].category, 'Düşün');
  assert.equal(preview.categories[0].total, 2);
  assert.equal(preview.categories[0].articles.length, 1);
  assert.ok(!Object.hasOwn(preview.categories[0].articles[0], 'content'));
  assert.equal((await worker.request('/api/articles?category=D%C3%BC%C5%9F%C3%BCn&offset=1&limit=1')).articles[0].slug, 'makale-b');
  assert.deepEqual((await worker.request('/api/articles/makale-a')).article.content, ['Tam metin']);
  assert.ok(await worker.cacheStorage.match('/images/articles/makale-a.webp'));

  const removed = (await worker.message({ type: 'book-remove-collection', collection: 'makaleler' })).at(-1);
  assert.equal(removed.articles, null);
  assert.ok(!await worker.cacheStorage.match('/images/articles/makale-a.webp'));
  await assert.rejects(worker.request('/api/articles/makale-a'), /Failed to fetch/);
});

test('işçi: günün makalesi internetsizken indirilmiş makalelerden seçilir ve sunucunun seçimiyle aynıdır', async () => {
  const { dailyArticleIndex } = require('../../../src/server/modules/content/article.service');
  const worker = loadWorker();
  for (let total = 1; total <= 60; total += 1) {
    for (const day of [20000, 20001, 20816]) {
      assert.equal(worker.context.dailyArticleIndex(total, day), dailyArticleIndex(total, day));
    }
  }

  await worker.message({ type: 'book-download-collection', collection: 'makaleler' });
  worker.state.online = false;
  const slugs = ['makale-a', 'makale-b'];
  const day = Math.floor((Date.now() + 3 * 60 * 60 * 1000) / (24 * 60 * 60 * 1000));
  const { article } = await worker.request('/api/articles/daily');
  assert.equal(article.slug, slugs[dailyArticleIndex(2, day)]);
});

test('işçi: koleksiyonun yüzdesi kitap sayısına değil boyuta göre ilerler', async () => {
  const progress = async sizes => (await loadWorker().message({ type: 'book-download-collection', collection: 'kuran', sizes }))
    .filter(message => message.type === 'progress')
    .map(message => Math.round((message.loaded / message.total) * 100));
  const weighted = await progress({ 'kuran-i-kerim': 97, 'cevsen-i-kebir': 1, tesbihat: 1, celcelutiye: 1 });
  assert.deepEqual([...new Set(weighted)], [0, 97, 98, 99, 100]);
  // Boyut göndermeyen eski sayfada kitaplar eşit sayılır.
  assert.deepEqual([...new Set(await progress())], [0, 25, 50, 75, 100]);
});
