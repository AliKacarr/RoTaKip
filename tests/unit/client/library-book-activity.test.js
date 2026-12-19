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
  for (const file of ['books.js', 'articles.js']) {
    const path = resolve(__dirname, '../../../src/client/features/articles', file);
    vm.runInContext(readFileSync(path, 'utf8'), context);
  }
  const books = window.RoTaKipLibraryBooks;
  const manager = Object.create(window.ArticlesManager.prototype);
  books.manager = manager;
  return { books, manager, requests, location: window.location };
}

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
