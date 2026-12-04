'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// İstemci dosyası klasik betik olduğundan Node'da sahte bir `window` ile yüklenir.
function loadProgress() {
  const source = fs.readFileSync(
    path.join(__dirname, '../../../src/client/features/tefekkur/tefekkur-kuran-progress.js'),
    'utf8'
  );
  const window = {};
  vm.runInNewContext(source, { window });
  return window.RoTaKipTefekkur.kuranProgress;
}

const progress = loadProgress();
// vm bağlamındaki nesnelerin prototipi farklıdır; karşılaştırma düz nesnelerle yapılır.
const plain = value => JSON.parse(JSON.stringify(value));

function makeItems(count) {
  return Array.from({ length: count }, (_value, index) => ({
    no: index + 1,
    videoId: `v${String(index).padStart(10, '0')}`,
    baslik: `${index + 1}. Cüz`,
    sureSaniye: 600
  }));
}

test('kuran-progress: bozuk kayıt varsayılana döner, geçerli alanlar korunur', () => {
  assert.deepEqual(plain(progress.normalizeStore(null)), plain(progress.emptyStore()));
  assert.deepEqual(plain(progress.normalizeStore({ v: 99, list: 'cuz' })), plain(progress.emptyStore()));

  const store = progress.normalizeStore({
    v: 1,
    list: 'cuz',
    autoNext: false,
    lists: {
      cuz: { current: 'abc', items: { abc: { t: '42.7', done: 'evet', at: 5 }, bad: null } },
      bilinmeyen: { current: 'x', items: {} }
    }
  });
  assert.equal(store.list, 'cuz');
  assert.equal(store.autoNext, false);
  assert.deepEqual(plain(store.lists.cuz), { current: 'abc', items: { abc: { t: 42, done: false, at: 5 } }, saved: {} });
  assert.deepEqual(plain(store.lists.sure), { current: '', items: {}, saved: {} });
  assert.equal(Object.hasOwn(store.lists, 'bilinmeyen'), false);
});

test('kuran-progress: kısa dinlenen ya da sona gelen video baştan açılır', () => {
  assert.equal(progress.resumeSeconds(null, 600), 0);
  assert.equal(progress.resumeSeconds({ t: 3 }, 600), 0);
  assert.equal(progress.resumeSeconds({ t: 125.9 }, 600), 125);
  assert.equal(progress.resumeSeconds({ t: 595 }, 600), 0);
});

test('kuran-progress: konum kaydı sona yaklaşınca tamamlandı işaretler', () => {
  assert.deepEqual(plain(progress.recordPosition(null, 61.4, 600, 10)), { t: 61, done: false, at: 10 });
  assert.deepEqual(plain(progress.recordPosition({ t: 61, done: false, at: 10 }, 595, 600, 20)), { t: 0, done: true, at: 20 });
  // Tamamlanmış video yeniden dinlenirse işaret kalır, konum güncellenir.
  assert.deepEqual(plain(progress.recordPosition({ t: 0, done: true, at: 20 }, 30, 600, 30)), { t: 30, done: true, at: 30 });
  assert.deepEqual(plain(progress.markCompleted({ t: 300, done: false, at: 1 }, 40)), { t: 0, done: true, at: 40 });
});

test('kuran-progress: açılışta kaldığı video, bittiyse sıradaki hazırlanır', () => {
  const items = makeItems(30);
  assert.equal(progress.resumeIndex([], { current: '', items: {} }), -1);
  assert.equal(progress.resumeIndex(items, { current: '', items: {} }), 0);
  assert.equal(progress.resumeIndex(items, { current: items[4].videoId, items: { [items[4].videoId]: { t: 90, done: false } } }), 4);
  assert.equal(progress.resumeIndex(items, { current: items[4].videoId, items: { [items[4].videoId]: { t: 0, done: true } } }), 5);
  // Son cüz bitmişse liste başa sarmaz, son cüzde kalır.
  assert.equal(progress.resumeIndex(items, { current: items[29].videoId, items: { [items[29].videoId]: { t: 0, done: true } } }), 29);
  // Kayıtlı son video yoksa ilk tamamlanmamış olan seçilir.
  const doneFirstTwo = { [items[0].videoId]: { done: true }, [items[1].videoId]: { done: true } };
  assert.equal(progress.resumeIndex(items, { current: 'silinmis', items: doneFirstTwo }), 2);
  assert.equal(progress.completedCount(items, { items: doneFirstTwo }), 2);
});

test('kuran-progress: arama Türkçe harf ve şapkalardan bağımsızdır, sayı numaraya bakar', () => {
  const yasin = { no: 36, baslik: 'Yâsîn Suresi' };
  const ihlas = { no: 112, baslik: 'İhlâs Suresi' };
  const enam = { no: 6, baslik: 'En\'âm Suresi' };
  assert.equal(progress.matchesQuery(yasin, ''), true);
  assert.equal(progress.matchesQuery(yasin, 'yasin'), true);
  assert.equal(progress.matchesQuery(ihlas, 'IHLAS'), true);
  assert.equal(progress.matchesQuery(enam, 'enam'), true);
  assert.equal(progress.matchesQuery(yasin, 'mülk'), false);
  assert.equal(progress.matchesQuery(yasin, '36'), true);
  assert.equal(progress.matchesQuery(ihlas, '11'), true);
  assert.equal(progress.matchesQuery(yasin, '11'), false);
});

test('kuran-progress: kaydedilenler', () => {
  const store = progress.normalizeStore({
    v: 1,
    lists: { sure: { saved: { a: true, b: false, c: 'evet' } } }
  });
  assert.deepEqual(plain(store.lists.sure.saved), { a: true });
  assert.equal(progress.isSaved(store.lists.sure, 'a'), true);
  assert.equal(progress.isSaved(store.lists.cuz, 'a'), false);

  const added = progress.toggleSaved(store.lists.sure.saved, 'x');
  assert.deepEqual(plain(added), { a: true, x: true });
  assert.deepEqual(plain(progress.toggleSaved(added, 'a')), { x: true });

  const data = { sure: { items: [{ videoId: 'a' }, { videoId: 'b' }] }, cuz: { items: [{ videoId: 'c' }] } };
  store.lists.cuz.saved.c = true;
  assert.deepEqual(plain(progress.savedEntries(data, store)), [
    { list: 'sure', index: 0, item: { videoId: 'a' } },
    { list: 'cuz', index: 0, item: { videoId: 'c' } }
  ]);
});

test('kuran-progress: süre biçimi', () => {
  assert.equal(progress.formatTime(57), '0:57');
  assert.equal(progress.formatTime(7460), '2:04:20');
  assert.equal(progress.partialRatio({ t: 150 }, 600), 0.25);
  assert.equal(progress.partialRatio({ t: 0, done: true }, 600), 0);
});

test('kuran-videolari.json: 114 sure ve 30 cüz sıralı ve eksiksiz', () => {
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../public/kuran-videolari.json'), 'utf8'));
  const expected = { sure: 114, cuz: 30 };
  for (const [key, count] of Object.entries(expected)) {
    const items = data.listeler[key].items;
    assert.equal(items.length, count, key);
    assert.deepEqual(items.map(item => item.no), Array.from({ length: count }, (_value, index) => index + 1));
    items.forEach(item => {
      assert.match(item.videoId, /^[\w-]{11}$/);
      assert.ok(item.baslik.length > 0);
      assert.ok(item.sureSaniye > 0);
    });
  }
  assert.equal(data.listeler.sure.items[35].baslik, 'Yâsîn Suresi');
  assert.equal(data.listeler.cuz.items[29].baslik, '30. Cüz');
});
