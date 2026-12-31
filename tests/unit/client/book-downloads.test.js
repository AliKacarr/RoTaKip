const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../../../src/client/shared/book-downloads.js'), 'utf8');
const QUEUE_KEY = 'rotakip:books:download-queue';

// İşçinin (offline-worker.js) mesaj yanıtlarını taklit eder; zamanlayıcılar elle çalıştırılır.
function load({ online = true, stored = {}, books = {}, fail = false } = {}) {
  const storage = new Map(Object.entries(stored));
  const listeners = {};
  const timers = [];
  const state = { sent: [], toasts: [], books: { ...books }, fail };
  class Channel {
    constructor() {
      this.port1 = { onmessage: null, close() {} };
      this.port2 = { reply: data => this.port1.onmessage?.({ data }) };
    }
  }
  const controller = {
    postMessage(message, [port]) {
      state.sent.push(message);
      queueMicrotask(() => {
        if (state.fail && message.type !== 'book-list') return port.reply({ type: 'result', ok: false, message: 'olmadı' });
        if (message.type === 'book-download') {
          port.reply({ type: 'progress', loaded: 1, total: 2 });
          state.books[message.slug] = {};
        }
        if (message.type === 'book-remove') delete state.books[message.slug];
        return port.reply({ type: 'result', ok: true, books: { ...state.books }, articles: null });
      });
    }
  };
  const navigator = { onLine: online, serviceWorker: { controller } };
  const window = {
    isNativeApp: () => true,
    caches: {},
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key)
    },
    addEventListener: (type, listener) => { (listeners[type] ||= []).push(listener); },
    dispatchEvent() {},
    setTimeout: (callback, delay) => timers.push({ callback, delay }),
    clearTimeout() {}
  };
  const document = {
    querySelector: () => null,
    createElement: () => ({ setAttribute() {}, classList: { add() {} }, remove() {} }),
    body: { appendChild: element => state.toasts.push(element.textContent) }
  };
  vm.runInNewContext(source, { window, navigator, document, MessageChannel: Channel, CustomEvent: class {}, console: { warn() {} } });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  return {
    api: window.RoTaKipBookDownloads,
    state,
    settle,
    queue: () => JSON.parse(storage.get(QUEUE_KEY) || '[]').map(item => item.target),
    sentTypes: () => state.sent.map(message => message.type).filter(type => type !== 'book-list'),
    async startUp() {
      timers.filter(timer => timer.delay === 4000).forEach(timer => timer.callback());
      await settle();
    },
    disconnect() {
      navigator.onLine = false;
    },
    async connect() {
      navigator.onLine = true;
      listeners.online.forEach(listener => listener());
      timers.filter(timer => timer.delay === 1000).forEach(timer => timer.callback());
      await settle();
    }
  };
}

test('kullanıcı istemeden hiçbir kitap indirilmez', async () => {
  const page = load();
  await page.startUp();
  await page.connect();
  assert.deepEqual(page.sentTypes(), []);
});

test('internet yokken istenen kitap sıraya yazılır, bağlantı gelince iner', async () => {
  const page = load({ online: false });
  await page.api.start('sozler', 'Sözler');
  assert.deepEqual(page.sentTypes(), []);
  assert.deepEqual(page.queue(), ['sozler']);
  assert.equal(page.state.toasts.at(-1), 'Sözler, internet gelince inecek.');
  await page.connect();
  assert.deepEqual(page.sentTypes(), ['book-download']);
  assert.deepEqual(page.queue(), []);
  assert.equal(page.api.has('sozler'), true);
});

test('sıradaki kitap uygulama yeniden açılınca iner, zaten inmişse yeniden inmez', async () => {
  const stored = { [QUEUE_KEY]: JSON.stringify([{ target: 'sozler', title: 'Sözler' }, { target: 'lemalar', title: "Lem'alar" }]) };
  const page = load({ stored, books: { sozler: {} } });
  await page.startUp();
  assert.deepEqual(page.state.sent.filter(message => message.type === 'book-download').map(message => message.slug), ['lemalar']);
  assert.deepEqual(page.queue(), []);
});

test('sıradaki indirme olmazsa kayıt durur; vazgeçilince silinir', async () => {
  const page = load({ stored: { [QUEUE_KEY]: JSON.stringify([{ target: 'sozler', title: 'Sözler' }]) }, fail: true });
  await page.startUp();
  assert.deepEqual(page.queue(), ['sozler']);
  assert.equal(page.api.active(), null);
  page.api.cancel('sozler');
  assert.deepEqual(page.queue(), []);
});

test('indirme bitmeden uygulama kapatılırsa sonraki açılışta yeniden başlar', async () => {
  const page = load();
  const download = page.api.start('sozler', 'Sözler');
  // Uygulama bu anda kapansa geriye bu kayıt kalır; ekranda ise "sırada" değil, iniyor görünür.
  const left = page.queue();
  assert.deepEqual(left, ['sozler']);
  assert.equal(page.api.isQueued('sozler'), false);
  await download;
  assert.deepEqual(page.queue(), []);

  const reopened = load({ stored: { [QUEUE_KEY]: JSON.stringify([{ target: left[0], title: 'Sözler' }]) } });
  await reopened.startUp();
  assert.deepEqual(reopened.sentTypes(), ['book-download']);
  assert.equal(reopened.api.has('sozler'), true);
  assert.deepEqual(reopened.queue(), []);
});

test('internet varken olmayan indirme sırada kalmaz; kesintide kalır', async () => {
  const page = load({ fail: true });
  await page.api.start('sozler', 'Sözler');
  assert.deepEqual(page.queue(), []);
  assert.equal(page.state.toasts.at(-1), 'Sözler indirilemedi. Tekrar deneyin.');
  const download = page.api.start('sozler', 'Sözler');
  page.disconnect();
  await download;
  assert.deepEqual(page.queue(), ['sozler']);
  assert.equal(page.api.isQueued('sozler'), true);
});

test('indirme olmazsa sırada bekleyen kitap yine denenir', async () => {
  const page = load({ fail: true });
  const first = page.api.start('sozler', 'Sözler');
  await page.api.start('lemalar', "Lem'alar");
  assert.equal(page.state.toasts.at(-1), "Lem'alar sıraya alındı.");
  await first;
  page.state.fail = false;
  await page.settle();
  assert.equal(page.api.has('lemalar'), true);
  assert.deepEqual(page.queue(), []);
});

test('düğme yazısı kalan boyutu gösterir; Mealli Kur\'an Kur\'an paketini paylaşır', async () => {
  const page = load({ books: { sozler: {} } });
  await page.api.refresh();
  assert.equal(page.api.withSize('İndir', 'sozler'), 'İndir · 0,6 MB');
  assert.equal(page.api.withSize('Tümünü indir', 'risale'), 'Tümünü indir · 3,8 MB');
  assert.equal(page.api.withSize('İndir', 'mealli-kuran-i-kerim'), page.api.withSize('İndir', 'kuran-i-kerim'));
  assert.equal(page.api.withSize('İndir', 'mealli-cevsen-i-kebir'), page.api.withSize('İndir', 'cevsen-i-kebir'));
  assert.match(page.api.withSize('İndir', 'mealli-hizbul-hakaik'), /MB/);
  assert.equal(page.api.withSize('İndir', 'mealli-hizbul-hakaik'), page.api.withSize('İndir', 'hizbul-hakaik'));
  assert.equal(page.api.withSize('İndir', 'yeni-kitap'), 'İndir');
  assert.equal(page.api.covers('risale', 'sozler'), true);
  assert.equal(page.api.covers('kuran', 'sozler'), false);
});
