'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function setup() {
  const requests = [];
  const window = {
    location: new URL('https://example.test/kitaplik?kitap=sozler'),
    screen: { width: 640, height: 480 },
    history: { state: null }
  };
  const context = vm.createContext({
    window,
    document: { removeEventListener() {} },
    navigator: { userAgent: 'test' },
    URLSearchParams,
    fetch: async (url, { body }) => {
      requests.push({ url, ...JSON.parse(body) });
      return { ok: true };
    }
  });
  for (const file of ['book-appearance.js', 'book-kuran.js', 'book-evrad.js', 'books.js', 'articles.js']) {
    const path = resolve(__dirname, '../../../src/client/features/articles', file);
    vm.runInContext(readFileSync(path, 'utf8'), context);
  }
  const books = window.RoTaKipLibraryBooks;
  const manager = Object.create(window.ArticlesManager.prototype);
  books.manager = manager;
  return { books, manager, requests, window, location: window.location };
}

test('Kitap görünümü eski boyutları taşır ve hatalı değerleri sınırlar', () => {
  const { books } = setup();
  const source = readFileSync(resolve(__dirname, '../../../src/client/features/articles/book-appearance.js'), 'utf8');
  const window = {};
  vm.runInNewContext(source, { window });
  const { preferences } = window.RoTaKipBookAppearance;
  assert.equal(books.settings.theme, 'sepya');
  const migrated = preferences({ theme: 'acik', fontIndex: 2 });
  assert.equal(migrated.latin, 23);
  assert.equal(migrated.arabic, 120);
  assert.equal(preferences({ arabic: 60 }).arabic, 70);
  assert.equal(preferences({ arabic: 113 }).arabic, 110);
  assert.equal(migrated.theme, 'acik');
  const reset = preferences({ theme: 'abc', arabic: 0, latin: 100, brightness: -8, alignment: 3 });
  assert.deepEqual({ ...reset, latinFonts: {} }, { ...books.settings, latinFonts: {} });
});

test('Kitaplık okuyucusu açılan kitabı kaydeder ve sayfa geçişinde kaydı tekrarlamaz', async () => {
  const { books, manager, requests, location } = setup();
  books.showReader = async () => true;

  await books.show(manager);
  location.search = '?kitap=sozler&sayfa=2';
  books.suspend();
  await books.show(manager);
  books.viewChanged('category');
  await books.show(manager);
  location.search = '?kitap=kuran-i-kerim&sure=2';
  await books.show(manager);

  assert.deepEqual(requests.map(({ url, action, section }) => [url, action, section]), [
    ['/api/visit-event', 'kitaplik_kitap_açma', 'sozler'],
    ['/api/visit-event', 'kitaplik_kitap_açma', 'sozler'],
    ['/api/visit-event', 'kitaplik_kitap_açma', 'kuran-i-kerim']
  ]);
});

test('Tesbihat sekmesinden açılan kitap Kitaplık yerine Tesbihat kaydı olur', async () => {
  const { books, manager, requests, window, location } = setup();
  books.showReader = async () => true;
  location.search = '?kitap=tesbihat&sayfa=1';
  window.history.state = { rotakipArticles: true, rotakipTesbihatVakit: 'sabah' };
  await books.show(manager);
  assert.deepEqual(requests.map(({ action, view, vakit }) => [action, view, vakit]), [
    ['tesbihat_bölüm_görüntüleme', 'reader', 'sabah']
  ]);
});

test('açılamayan kitap ve okuyucu kapandıktan sonra biten istek kaydedilmez', async () => {
  const { books, manager, requests, location } = setup();
  books.showReader = async () => false;
  await books.show(manager);

  const pending = Promise.withResolvers();
  books.showReader = () => pending.promise;
  const opening = books.show(manager);
  location.pathname = '/tesbihat';
  books.suspend();
  pending.resolve(true);
  await opening;

  assert.deepEqual(requests, []);
});

test('Kur’an sayfaları surelerden toplanır; ortak sayfada her iki surenin ayetleri sırayla gelir', async () => {
  const { books } = setup();
  const toc = [{ index: 1, page: 1 }, { index: 2, page: 3 }, { index: 3, page: 3 }, { index: 4, page: 5 }];
  const book = { kind: 'kuran', slug: 'kuran', toc, pageCount: 6 };
  const ayat = {
    1: [{ n: 4, page: 2 }, { n: 5, page: 3 }],
    2: [{ n: 1, page: 3 }],
    3: [{ n: 1, page: 3 }, { n: 2, page: 4 }],
    4: [{ n: 1, page: 5 }]
  };
  const loaded = [];
  books.loadKuranSection = async (_book, sure) => {
    loaded.push(sure);
    return { section: { index: sure, ayat: ayat[sure] } };
  };
  const data = await books.loadKuranPages(book, 3, 2);
  assert.deepEqual(loaded, [1, 2, 3]);
  assert.deepEqual([data.from, data.to, data.previous, data.next], [3, 4, 2, 5]);
  assert.deepEqual(JSON.parse(JSON.stringify(data.sections.map(page => [page.index, page.parts.map(part => `${part.section.index}:${part.ayat.map(ayah => ayah.n)}`)]))),
    [[3, ['1:5', '2:1', '3:1']], [4, ['3:2']]]);
  const last = await books.loadKuranPages(book, 6, 3);
  assert.deepEqual([last.to, last.next], [6, null]);
});

test('okuma çizgisine göre sayfa ile aynı sayfadaki metin parçası birlikte değişir', () => {
  const { books } = setup();
  const block = (number, bottom) => ({
    dataset: { block: String(number) },
    getBoundingClientRect: () => ({ bottom })
  });
  const pages = [
    { dataset: { page: '240' }, getBoundingClientRect: () => ({ bottom: 48 }) },
    { dataset: { page: '241' }, children: [block(0, 54), block(1, 142)] }
  ];
  books.readerSection = { querySelector: () => ({ offsetHeight: 54 }) };
  books.readerBody = { querySelector: () => ({ children: pages }) };
  const updates = [];
  books.updateReaderPosition = (page, step) => updates.push([page, step]);
  books.updatePagePosition();
  assert.deepEqual(updates, [[241, 2]]);

  // Evradın Arapça görünümünde ayetler tek paragrafta akar: çizgideki ayet sayılır.
  const flow = { dataset: { evradFlow: 'true' }, children: [block(3, 60), block(5, 200)], getBoundingClientRect: () => ({ bottom: 200 }) };
  pages[1].children = [block(0, 54), flow];
  books.updatePagePosition();
  assert.deepEqual(updates[1], [241, 6]);
});

function setupReaderSheet() {
  const { books, manager, window } = setup();
  manager.currentView = 'book-reader';
  const block = {
    dataset: { block: '4' },
    isConnected: true,
    offsetTop: 340,
    getBoundingClientRect: () => ({ top: block.offsetTop - window.scrollY })
  };
  Object.assign(books.reader, { currentPage: 242, step: 5 });
  books.readerBody = {
    querySelector(selector) {
      assert.equal(selector, '[data-page="242"] [data-block="4"]');
      return block;
    }
  };
  books.tools = { sheetClosed() {}, resetScroll() {}, detach() {} };
  Object.assign(window, {
    scrollY: 401,
    scrollBy(_x, y) { this.scrollY += y; },
    history: { scrollRestoration: 'auto', pushState() {}, back() {} },
    setTimeout, clearTimeout, requestAnimationFrame: setImmediate
  });
  books.trackSheet({ close() {} });
  const back = () => assert.equal(books.consumeSheetPopState(), true);
  return { books, window, block, back };
}

test('Araçlar veya Fihrist kapanırken öne üç sayfa eklense de aynı satır ekranda kalır', async () => {
  const { books, window, block, back } = setupReaderSheet();
  const top = block.getBoundingClientRect().top;
  block.offsetTop += 2102;
  window.scrollY += 2102;
  const closed = books.hideSheet();
  back();
  // Geçmişe dönüldüğünde tarayıcı sayfalar eklenmeden önceki değeri uyguluyor.
  window.scrollY = 401;
  await closed;
  assert.equal(block.getBoundingClientRect().top, top);
  assert.equal(window.scrollY, 2503);
  assert.equal(books.reader.sheetPosition, null);
});

test('geri tuşuyla panel kapanınca konum düzeltilir, okuyucudan ayrılınca düzeltme iptal edilir', async () => {
  for (const leaving of [false, true]) {
    const { books, window, back } = setupReaderSheet();
    back();
    window.scrollY = 0;
    if (leaving) books.detachReader();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(books.openSheet, null);
    assert.equal(window.scrollY, leaving ? 0 : 401);
  }
});

test('Görünüm kapanınca değişen yazı boyutunun son önizlemesi korunur', async () => {
  const { books, window, block, back } = setupReaderSheet();
  books.readerSection = { querySelector: () => ({ getBoundingClientRect: () => ({ height: 52 }) }) };
  window.scrollTo = ({ top }) => { window.scrollY = top; };
  block.offsetTop = 900;
  books.restoreReadingLine();
  assert.equal(window.scrollY, 836);
  const closed = books.hideSheet();
  back();
  await closed;
  assert.equal(window.scrollY, 836);
});

test('yatay gezinme kitap sınırlarını ve Kur’an’ın basılı sayfa numarasını kullanır', () => {
  const { books } = setup();
  const visited = [];
  books.goToPage = async (page, block) => visited.push([page, block]);
  books.goToMushafPage = async page => visited.push(page);
  books.reader.book = { kind: 'risale', firstPage: 4, lastPage: 7 };
  books.reader.currentPage = 4;
  books.turnPage(-1);
  books.turnPage(1);
  books.reader.book = { kind: 'kuran', unit: 'sure' };
  books.reader.currentPage = 604;
  books.turnPage(1);
  books.turnPage(-1);
  assert.deepEqual(visited, [[5, null], 603]);
});

test('kitap paneli koleksiyonun üstünde açılır; geri tuşu koleksiyona döner, kitap açılınca ikisi de kapanır', async () => {
  const { books, manager, window } = setup();
  manager.currentView = 'home';
  const moves = [];
  Object.assign(window, { setTimeout, clearTimeout });
  Object.assign(window.history, {
    pushState() { moves.push('+'); }, back() { moves.push(-1); }, go(count) { moves.push(count); }
  });
  const panel = () => ({ closed: false, close() { this.closed = true; } });
  const collection = panel();
  const open = () => {
    const menu = panel();
    books.trackSheet(menu, { over: true });
    return menu;
  };
  books.trackSheet(collection);
  let menu = open();
  assert.equal(books.consumeSheetPopState(), true);
  assert.deepEqual([menu.closed, collection.closed, books.openSheet === collection], [true, false, true]);

  menu = open();
  const stepped = books.hideSheet(menu, { stepBack: true });
  books.consumeSheetPopState();
  await stepped;
  assert.deepEqual([menu.closed, collection.closed, books.openSheet === collection], [true, false, true]);

  // Fihrist kitap panelinin yerine geçer, koleksiyon altta kalır.
  menu = open();
  const drawer = panel();
  books.trackSheet(drawer);
  assert.deepEqual([menu.closed, collection.closed, books.openSheet === drawer], [true, false, true]);
  const closing = books.hideSheet();
  books.consumeSheetPopState();
  await closing;
  assert.deepEqual([drawer.closed, collection.closed, books.openSheet, books.sheetEntry], [true, true, null, false]);
  assert.deepEqual(moves, ['+', '+', '+', -1, '+', -2]);
});
