'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SOURCE = fs.readFileSync(path.join(__dirname, '../../../src/client/features/articles/book-offline.js'), 'utf8');

test('indirme şeridi kitabın adını doğru ekle yazar, bilinmeyen kitapta genel cümle kalır', () => {
  const window = { RoTaKipBookDownloads: {} };
  vm.runInNewContext(SOURCE, { window });
  const { offerText } = window.RoTaKipBookOffline;
  const expected = [
    ['kuran-i-kerim', "Kur'an-ı Kerim", "Kur'an-ı Kerim'i"],
    ['mealli-kuran-i-kerim', "Mealli Kur'an-ı Kerim", "Mealli Kur'an-ı Kerim'i"],
    ['cevsen-i-kebir', 'Cevşen-i Kebîr', "Cevşen-i Kebîr'i"],
    ['mealli-cevsen-i-kebir', 'Mealli Cevşen-i Kebîr', "Mealli Cevşen-i Kebîr'i"],
    ['hizbul-hakaik', "Hizbü'l-Hakaik", "Hizbü'l-Hakaik'i"],
    ['mealli-hizbul-hakaik', "Mealli Hizbü'l-Hakaik", "Mealli Hizbü'l-Hakaik'i"],
    ['hizbul-kuran', "Hizbü'l-Kur'an", "Hizbü'l-Kur'an'ı"],
    ['celcelutiye', 'Celcelûtiye', "Celcelûtiye'yi"],
    ['kenzul-ars', "Kenzü'l-Arş", "Kenzü'l-Arş'ı"],
    ['barla-lahikasi', 'Barla Lâhikası', "Barla Lâhikası'nı"],
    ['emirdag-lahikasi-2', 'Emirdağ Lâhikası 2', "Emirdağ Lâhikası 2'yi"],
    ['yeni-kitap', 'Yeni Kitap', 'Bu kitabı']
  ];
  for (const [slug, title, object] of expected) {
    assert.equal(offerText({ slug, title }), `${object} internetsiz de okuyabilirsiniz.`);
  }
});

// Gerçek indirme modülü sahte servis çalışanıyla yüklenir; şerit açılıp düğmeleri döndürülür.
async function openHint(slug, books = {}) {
  const requests = [];
  const buttons = [];
  const createElement = tag => {
    const element = { tag, isConnected: true, setAttribute() {}, append() {}, remove() {}, addEventListener(_type, listener) { this.click = listener; } };
    if (tag === 'button') buttons.push(element);
    return element;
  };
  const controller = {
    postMessage(message, [port]) {
      requests.push(message);
      port.onmessage?.({ data: { type: 'result', ok: true, books } });
    }
  };
  class MessageChannel {
    constructor() {
      this.port1 = { close() {} };
      const { port1 } = this;
      this.port2 = { get onmessage() { return port1.onmessage; } };
    }
  }
  const storage = new Map();
  const window = {
    isNativeApp: () => true, caches: {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
    setTimeout() {}, clearTimeout() {},
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) }
  };
  const navigator = { onLine: true, serviceWorker: { controller } };
  const context = vm.createContext({ window, navigator, MessageChannel, CustomEvent: class {}, console, document: { createElement, querySelector: () => null, body: { appendChild() {} } } });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../../src/client/shared/book-downloads.js'), 'utf8'), context);
  vm.runInContext(SOURCE, context);
  await window.RoTaKipBookDownloads.refresh();
  const hint = window.RoTaKipBookOffline.createHint({ append() {} });
  for (const page of [1, 2, 3]) hint.seen({ slug, title: slug }, page);
  return {
    labels: buttons.map(button => button.textContent).filter(Boolean),
    async press(index) {
      buttons[index].click();
      await new Promise(resolve => { setImmediate(resolve); });
      const { type, slug: book, collection } = requests.find(message => message.type.startsWith('book-download'));
      return `${type}:${book || collection}`;
    }
  };
}

test('Kur\'an, Mealli Kur\'an, Cevşen ve evrad şeridinde tek düğme vardır, bölümün tamamını indirir', async () => {
  for (const slug of ['kuran-i-kerim', 'mealli-kuran-i-kerim', 'cevsen-i-kebir', 'mealli-cevsen-i-kebir', 'mealli-hizbul-hakaik']) {
    const hint = await openHint(slug, { tesbihat: {} });
    assert.deepEqual(hint.labels, ['İndir · 4,9 MB']);
    assert.equal(await hint.press(0), 'book-download-collection:kuran');
  }
});

test('Risale şeridinde "İndir" yalnız kitabı, ikinci düğme koleksiyonu indirir', async () => {
  const risale = await openHint('mesnevi-i-nuriye');
  assert.deepEqual(risale.labels, ['İndir · 0,2 MB', 'Tüm Risale-i Nur · 4,4 MB']);
  assert.equal(await risale.press(0), 'book-download:mesnevi-i-nuriye');
  assert.equal(await (await openHint('mesnevi-i-nuriye')).press(1), 'book-download-collection:risale');
});
