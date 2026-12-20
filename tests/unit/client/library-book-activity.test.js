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
    screen: { width: 640, height: 480 }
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
  for (const file of ['book-appearance.js', 'books.js', 'articles.js']) {
    const path = resolve(__dirname, '../../../src/client/features/articles', file);
    vm.runInContext(readFileSync(path, 'utf8'), context);
  }
  const books = window.RoTaKipLibraryBooks;
  const manager = Object.create(window.ArticlesManager.prototype);
  books.manager = manager;
  return { books, manager, requests, location: window.location };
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
  assert.equal(migrated.arabic, 115);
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

test('ortak Mushaf sayfasına numarayla geçişte meal düzeni ve ilk ayet korunur', async () => {
  const { books } = setup();
  const toc = [{ index: 1, page: 1 }, { index: 2, page: 3 }, { index: 3, page: 3 }];
  books.reader.book = { kind: 'kuran', slug: 'kuran', toc };
  const ayat = {
    1: [{ n: 4, page: 2 }, { n: 5, page: 3 }],
    2: [{ n: 1, page: 3 }],
    3: [{ n: 1, page: 3 }, { n: 2, page: 4 }]
  };
  books.loadKuranSection = async (_book, sure) => ({ section: { index: sure, ayat: ayat[sure] } });
  books.openSure = async (...args) => args;
  for (const view of ['meal', 'ikisi']) {
    assert.deepEqual(await books.openMushafPage(3, null, books.sequence, view), [1, 5, books.sequence, view]);
  }
  books.renderMushafPage = (_page, parts) => parts.map(part => part.section.index);
  books.showKuranContent = data => data;
  const page = await books.openMushafPage(3, { sure: 2, ayet: 1 });
  assert.deepEqual([...page.content], [1, 2, 3]);
  assert.equal(page.sure, 2);
  assert.equal(page.view, 'arapca');
  assert.equal(await books.openMushafPage(3, null, books.sequence - 1, 'meal'), false);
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
});

test('yatay gezinme kitap sınırlarını ve Kur’an’ın basılı sayfa numarasını kullanır', () => {
  const { books } = setup();
  const visited = [];
  books.goToPage = (page, block) => visited.push([page, block]);
  books.goToMushafPage = page => visited.push(page);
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
