'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { KITAPLAR, nameEpisodes, ordinalTr, parseTitle, selectReading } = require('../../../scripts/import-risale-dinle');
const { TEFEKKUR_BOOKS } = require('../../../src/server/modules/activity/activity.service');

const projectRoot = path.join(__dirname, '../../..');
const readClient = file => fs.readFileSync(path.join(projectRoot, 'src/client/features/tefekkur', file), 'utf8');

// İstemci dosyaları klasik betik olduğundan Node'da sahte bir `window` ile yüklenir.
const window = { escapeHtml: value => String(value) };
const context = vm.createContext({ window });
['tefekkur-core.js', 'tefekkur-kuran-progress.js', 'tefekkur-seri-progress.js', 'tefekkur-seri-rows.js'].forEach(file => {
  vm.runInContext(readClient(file), context);
});
const { SECTIONS, kuranProgress, seriProgress, seriRows } = window.RoTaKipTefekkur;
// vm bağlamındaki nesnelerin prototipi farklıdır; karşılaştırma düz nesnelerle yapılır.
const plain = value => JSON.parse(JSON.stringify(value));

const data = JSON.parse(fs.readFileSync(path.join(projectRoot, 'public/risale-dinle.json'), 'utf8'));
const books = plain(SECTIONS['risale-dinle'].kitaplar);
const itemsOf = slug => data.seriler[`risale-${slug}`].items;
const found = (slug, query) => plain(seriProgress.searchItems(itemsOf(slug), query)).map(index => itemsOf(slug)[index]);

test('risale-dinle: kitap listesi istemcide, scriptte, veri dosyasında ve sunucuda aynıdır', () => {
  const slugs = Object.keys(books);
  assert.equal(slugs.length, 15);
  assert.deepEqual(KITAPLAR.map(kitap => kitap.key), slugs);
  assert.deepEqual(Object.keys(data.seriler), slugs.map(slug => `risale-${slug}`));
  assert.deepEqual(TEFEKKUR_BOOKS, slugs);
  KITAPLAR.forEach(kitap => {
    assert.equal(books[kitap.key], kitap.baslik);
    assert.equal(data.seriler[`risale-${kitap.key}`].baslik, kitap.baslik);
    assert.ok(seriProgress.isSeriesKey(`risale-${kitap.key}`));
  });
});

test('risale-dinle.json: bölümler eksiksiz ve sıralı, videolar tekil', () => {
  const seen = new Set();
  KITAPLAR.forEach(kitap => {
    const { items, okuyan } = data.seriler[`risale-${kitap.key}`];
    assert.equal(items.length, kitap.expected, kitap.baslik);
    assert.ok(okuyan);
    items.forEach((item, index) => {
      assert.equal(item.no, index + 1);
      assert.match(item.videoId, /^[\w-]{11}$/);
      assert.ok(!seen.has(item.videoId), item.videoId);
      seen.add(item.videoId);
      assert.ok(item.baslik && item.sureSaniye > 0);
      if (item.sayfa) assert.ok(item.sayfa[0] <= item.sayfa[1]);
    });
  });
});

test('risale-dinle: kitabın adresi ile kayıt anahtarı birbirine çevrilir', () => {
  assert.equal(seriProgress.isBook('sozler'), true);
  ['', 'metin', 'constructor', null, undefined].forEach(value => assert.equal(seriProgress.isBook(value), false));
  assert.equal(seriProgress.seriesOfRoute({ view: 'seri', bolum: 'risale-dinle', mod: 'sozler' }), 'risale-sozler');
  assert.equal(seriProgress.seriesOfRoute({ view: 'seri', bolum: 'podcast' }), 'podcast');
  assert.deepEqual(plain(seriProgress.routeOf('risale-sozler')), { view: 'seri', bolum: 'risale-dinle', mod: 'sozler' });
  assert.deepEqual(plain(seriProgress.routeOf('podcast')), { view: 'seri', bolum: 'podcast' });
  assert.equal(seriProgress.bookOf('risale-olmayan'), '');
});

test('risale-dinle: bütün kitapların ve podcast\'in kaydı doğrulamadan geçer, hesaba eşitlenen boyutu aşmaz', () => {
  const { ACCOUNT_DATA_LIMITS } = require('../../../src/server/modules/accounts/account.models');
  const podcast = JSON.parse(fs.readFileSync(path.join(projectRoot, 'public/podcast.json'), 'utf8'));
  const store = seriProgress.emptyStore();
  Object.entries({ ...data.seriler, ...podcast.seriler }).forEach(([key, { items }]) => {
    const list = seriProgress.ensureSeries(store, key);
    items.forEach(item => { list.items[item.videoId] = { t: 1234, done: true, at: 1798000000000 }; });
  });
  const saved = plain(seriProgress.normalizeStore(plain(store)));
  assert.equal(Object.keys(saved.lists).length, 16);
  assert.ok(Buffer.byteLength(JSON.stringify(saved)) < ACCOUNT_DATA_LIMITS['tefekkur-seri'] * 0.75);
});

test('risale-dinle: kitabın ilerlemesi süreye göre hesaplanır', () => {
  const items = [{ videoId: 'a', sureSaniye: 100 }, { videoId: 'b', sureSaniye: 300 }];
  assert.deepEqual(plain(seriProgress.summary(items, undefined)), { count: 2, done: 0, totalSeconds: 400, ratio: 0 });
  assert.deepEqual(plain(seriProgress.summary(items, { items: { a: { t: 0, done: true }, b: { t: 100, done: false } } })), { count: 2, done: 1, totalSeconds: 400, ratio: 0.5 });
  // Bitirilmiş bölüm yeniden dinlenirken ilerleme düşmez.
  assert.equal(seriProgress.summary(items, { items: { a: { t: 10, done: true } } }).ratio, 0.25);
  assert.equal(seriProgress.summary([], null).ratio, 0);
  // Satırda toplam süre yazmaz; dinlenen bölüm yalnız başlanan kitapta yazar.
  assert.equal(seriProgress.countText({ count: 0, done: 0, ratio: 0 }, 'bölüm', 'dinlendi'), '');
  assert.equal(seriProgress.countText({ count: 121, done: 0, ratio: 0 }, 'bölüm', 'dinlendi'), '121 bölüm');
  assert.equal(seriProgress.countText({ count: 121, done: 5, ratio: 0.03 }, 'bölüm', 'dinlendi'), '5 / 121 bölüm dinlendi');
});

test('risale-dinle: en son dinlenen kitap bulunur', () => {
  const store = seriProgress.emptyStore();
  assert.equal(seriProgress.latestSeries(store, ['risale-sozler']), '');
  seriProgress.ensureSeries(store, 'risale-sozler').items.a = { t: 5, done: false, at: 10 };
  seriProgress.ensureSeries(store, 'risale-mektubat').items.b = { t: 5, done: false, at: 20 };
  seriProgress.ensureSeries(store, 'siyer').items.c = { t: 5, done: false, at: 30 };
  assert.equal(seriProgress.latestSeries(store, ['risale-sozler', 'risale-mektubat']), 'risale-mektubat');
});

test('risale-dinle arama: sayı önce bölümün numarası, sonra konudaki numara, sonra sayfadır', () => {
  assert.ok(found('sozler', '23').length > 0);
  assert.ok(found('sozler', '23').every(item => item.baslik === 'Yirmi Üçüncü Söz'));
  assert.deepEqual(found('sozler', '23. söz'), found('sozler', '23'));
  assert.deepEqual(found('sozler', 'yirmi üçüncü'), found('sozler', '23'));
  // "1–3. Hakikat" bölümü 2. Hakikat'i de içerir.
  assert.deepEqual(found('sozler', '10. söz 2. hakikat').map(item => [item.baslik, item.konu]), [['Onuncu Söz', 'Haşir Risalesi, 1–3. Hakikat']]);
  assert.ok(found('sozler', 'haşir').every(item => item.birim === 10));
  assert.ok(found('lemalar', 'HASTALAR').every(item => item.birim === 25));
  assert.deepEqual(found('barla-lahikasi', '190').map(item => item.baslik), ['Sayfa 180–193']);
  assert.deepEqual(found('sikke-i-tasdik-i-gaybi', 'sayfa 135').map(item => item.sayfa), [[131, 138]]);
  assert.equal(found('sozler', '').length, 121);
  assert.equal(found('sozler', 'olmayanbölüm').length, 0);
  assert.equal(found('sozler', '999').length, 0);
});

test('risale-dinle satırı: konu, sayfa ve süre; yarıda kalanda yüzde, bitende işaret', () => {
  const row = { item: { no: 14, videoId: 'x', baslik: 'Sekizinci Şua', konu: '3. parça', sayfa: [131, 138], sureSaniye: 841 }, index: 13, seconds: 0, ratio: 0, done: false, current: false, playing: false };
  const status = change => seriRows.dinle.status({ ...row, ...change }).replaceAll('\u00a0', ' ');
  assert.equal(status({}), '3. parça · Sayfa 131–138 · 14:01');
  assert.equal(status({ done: true }), '3. parça · Sayfa 131–138 · 14:01 · Tamamlandı');
  const seconds = 320;
  assert.equal(status({ seconds, ratio: kuranProgress.partialRatio({ t: seconds }, 841) }), '3. parça · Sayfa 131–138 · 5:20 / 14:01 · %38');
  // Başlığı zaten sayfa olan bölümde sayfa ikinci kez yazılmaz.
  assert.equal(seriRows.dinle.status({ ...row, item: { no: 2, baslik: 'Sayfa 10–20', konu: '7. Mesele', sayfa: [10, 20], sureSaniye: 60 } }), '7. Mesele · 1:00');
  assert.match(seriRows.dinle.html({ ...row, done: true, current: true }), /class="tefekkur-kuran-row is-done is-current" data-index="13" aria-current="true"[\s\S]*?fa-check[\s\S]*?data-row-bar[^>]* hidden/);
});

test('import-risale-dinle: video başlığı çözülür', () => {
  assert.equal(ordinalTr(20), 'Yirminci');
  assert.equal(ordinalTr(33), 'Otuz Üçüncü');
  assert.deepEqual(parseTitle('16 - 10.Söz - 06 (1-3.Hakikat)  [A.Köseoğlu]'), { sira: 16, okuyan: 'A.Köseoğlu', baslik: 'Onuncu Söz', konu: '1–3. Hakikat', birim: 10 });
  assert.deepEqual(parseTitle('4 - Barla-04 (s24-33)  [A.Köseoğlu]'), { sira: 4, okuyan: 'A.Köseoğlu', baslik: 'Sayfa 24–33', konu: '', sayfa: [24, 33] });
  assert.equal(parseTitle('Onuncu Söz'), null);
});

test('import-risale-dinle: yalnız ilk okuma alınır, ek bölümler yerine girer, aynı adlılar numaralanır', () => {
  const video = (title, videoId) => ({ title, videoId });
  const reading = selectReading([
    video('2 - Konferans  [A.Köseoğlu]', 'c'),
    video('1 - 10.Söz  [A.Köseoğlu]', 'a'),
    video('3 - 10.Söz  [B.Okuyan]', 'x'),
    video('4 - Lemaat - 1  [M.Akçay]', 'b'),
    video('5 - 11.Söz  [M.Akçay]', 'y')
  ], { ekler: { okuyan: 'M.Akçay', baslik: /^Lemaat/, once: 'Konferans' }, adlar: { 10: 'Haşir Risalesi' } });
  assert.deepEqual(reading.map(({ videoId, baslik, konu }) => [videoId, baslik, konu]), [
    ['a', 'Onuncu Söz', 'Haşir Risalesi'],
    ['b', 'Lemaat', '1. parça'],
    ['c', 'Konferans', '']
  ]);
  assert.deepEqual(nameEpisodes([{ baslik: 'Habbe', konu: '' }, { baslik: 'Habbe', konu: '' }]).map(entry => entry.konu), ['1. parça', '2. parça']);
});
