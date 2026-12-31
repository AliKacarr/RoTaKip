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
  assert.equal(progress.formatPartial(754, 2710), '12:34 / 45:10 · %27');
  assert.equal(progress.formatPartial(5, 2710), '0:05 / 45:10 · %1');
  assert.equal(progress.partialRatio({ t: 150 }, 600), 0.25);
  assert.equal(progress.partialRatio({ t: 0, done: true }, 600), 0);
});

test('kuran-progress: okuyucu listeleri tanınır, bozuk anahtarlar atılır', () => {
  assert.equal(progress.isKind('sure'), true);
  assert.equal(progress.isKind('sure-muaiqly'), false);
  assert.equal(progress.isListKey('sure-muaiqly'), true);
  assert.equal(progress.isListKey('cuz-kerim-ozturk'), true);
  ['', 'sure-', '-sure', 'sureX', 'ayet-ali', 'sure-Ali', '__proto__', 'sure-a b', `sure-${'a'.repeat(40)}`].forEach(key => {
    assert.equal(progress.isListKey(key), false, key);
  });
  assert.equal(progress.kindOf('cuz-ali-turan'), 'cuz');
  assert.equal(progress.kindOf('sure'), 'sure');
  assert.equal(progress.kindOf('kuran'), '');

  const store = progress.normalizeStore({
    v: 1,
    list: 'sure-muaiqly',
    reciters: { sure: 'sure-muaiqly', cuz: 'sure-alafasy' },
    lists: {
      'sure-muaiqly': { current: 'abc', items: { abc: { t: 12, done: false, at: 1 } }, saved: { abc: true } },
      '__proto__': { current: 'x', items: {} }
    }
  });
  assert.equal(store.list, 'sure-muaiqly');
  // Seçili okuyucu kendi türünden olmalıdır.
  assert.deepEqual(plain(store.reciters), { sure: 'sure-muaiqly' });
  assert.deepEqual(plain(store.lists['sure-muaiqly']), { current: 'abc', items: { abc: { t: 12, done: false, at: 1 } }, saved: { abc: true } });
  assert.deepEqual(plain(store.lists.cuz), { current: '', items: {}, saved: {} });

  const created = progress.ensureList(store, 'cuz-ali-turan');
  assert.deepEqual(plain(created), { current: '', items: {}, saved: {} });
  assert.equal(progress.ensureList(store, 'cuz-ali-turan'), created);
  assert.equal(progress.ensureList(store, 'bilinmeyen'), null);
});

test('kuran-progress: okuyucu seçenekleri ve seçili liste', () => {
  const items = [{ no: 1, videoId: 'a' }, { no: 2, videoId: 'b' }];
  const data = {
    sure: { okuyucu: 'Diyanet Dijital', kanalAdi: 'Diyanet Dijital', items },
    'sure-muaiqly': { okuyucu: 'Mahir al-Muaiqly', kanalAdi: 'HAK YOLCUSU', items },
    'sure-bos': { okuyucu: 'Boş', items: [] },
    cuz: { kanalAdi: 'DiyanetTV', items }
  };
  assert.deepEqual(plain(progress.reciterOptions('sure', data)), [
    { key: 'sure', name: 'Diyanet Dijital', channel: 'Diyanet Dijital' },
    { key: 'sure-muaiqly', name: 'Mahir al-Muaiqly', channel: 'HAK YOLCUSU' }
  ]);
  // Okuyucu adı yoksa kanal adı gösterilir.
  assert.deepEqual(plain(progress.reciterOptions('cuz', data)), [{ key: 'cuz', name: 'DiyanetTV', channel: 'DiyanetTV' }]);
  assert.deepEqual(plain(progress.reciterOptions('cuz', undefined)), []);

  const store = progress.normalizeStore({ v: 1, reciters: { sure: 'sure-muaiqly', cuz: 'cuz-silinmis' } });
  assert.equal(progress.resolveList('sure', store, data), 'sure-muaiqly');
  // Veri dosyasında olmayan ya da boş liste türün varsayılanına döner.
  assert.equal(progress.resolveList('cuz', store, data), 'cuz');
  assert.equal(progress.resolveList('sure', { reciters: { sure: 'sure-bos' } }, data), 'sure');
  // Veri henüz yüklenmediyse kayıtlı seçim doğrulanmadan kullanılır.
  assert.equal(progress.resolveList('sure', store, undefined), 'sure-muaiqly');
  assert.equal(progress.resolveList('sure', progress.emptyStore(), undefined), 'sure');

  assert.equal(progress.indexByNo([{ no: 1 }, { no: 2 }, { no: 5 }], 5), 2);
  assert.equal(progress.indexByNo([{ no: 1 }], 9), -1);
});

test('kuran-progress: kaydedilenler okuyucu listelerinden de gelir, sure önce cüz sonra', () => {
  const data = {
    cuz: { items: [{ videoId: 'c' }] },
    'cuz-ali-turan': { items: [{ videoId: 'd' }] },
    sure: { items: [{ videoId: 'a' }] },
    'sure-muaiqly': { items: [{ videoId: 'b' }] }
  };
  const store = progress.emptyStore();
  ['sure', 'sure-muaiqly', 'cuz', 'cuz-ali-turan'].forEach((key, index) => {
    progress.ensureList(store, key).saved[['a', 'b', 'c', 'd'][index]] = true;
  });
  assert.deepEqual(plain(progress.savedEntries(data, store)).map(entry => entry.list), ['sure', 'sure-muaiqly', 'cuz', 'cuz-ali-turan']);
});

test('kuran-videolari.json: her okuyucu için 114 sure ya da 30 cüz, sıralı ve eksiksiz', () => {
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../public/kuran-videolari.json'), 'utf8'));
  const expected = { sure: 114, cuz: 30 };
  const keys = Object.keys(data.listeler);
  assert.ok(keys.includes('sure') && keys.includes('cuz'), 'varsayılan listeler');
  const seenVideos = new Set();
  for (const key of keys) {
    assert.equal(progress.isListKey(key), true, key);
    const list = data.listeler[key];
    const kind = progress.kindOf(key);
    assert.equal(list.tur, kind, key);
    assert.ok(list.okuyucu.length > 0 && list.kanalAdi.length > 0, key);
    const count = expected[kind];
    assert.equal(list.items.length, count, key);
    assert.deepEqual(list.items.map(item => item.no), Array.from({ length: count }, (_value, index) => index + 1), key);
    list.items.forEach(item => {
      assert.match(item.videoId, /^[\w-]{11}$/);
      assert.ok(item.baslik.length > 0);
      assert.ok(item.sureSaniye > 0);
      // İlerleme video kimliğiyle tutulur; bir video iki listede bulunmamalıdır.
      assert.equal(seenVideos.has(item.videoId), false, `${key}: ${item.videoId}`);
      seenVideos.add(item.videoId);
    });
    // Sure adları tüm okuyucularda aynıdır (varsayılan listeden gelir).
    if (kind === 'sure') assert.deepEqual(list.items.map(item => item.baslik), data.listeler.sure.items.map(item => item.baslik), key);
  }
  assert.equal(data.listeler.sure.items[35].baslik, 'Yâsîn Suresi');
  assert.equal(data.listeler.cuz.items[29].baslik, '30. Cüz');
});

test('import-kuran-videolari: numarasız listede yanlış sıra sure adından düzeltilir', () => {
  const { assignNumbers } = require('../../../scripts/import-kuran-videolari');
  const names = new Map([[1, 'Âl-i İmrân Suresi'], [2, 'Haşr Suresi'], [3, 'Mümtehine Suresi'], [4, 'Zümer Suresi']]);
  const titles = ['Ali İmran Suresi - Nasser al Qatami', 'Mümtehine Suresi   Nasser al Qatami', 'Haşr Suresi | Nasser al Qatami', 'AFFEDER... | ZÜMER SURESİ - NASSER AL QATAMİ..'];
  assert.deepEqual(assignNumbers(titles, names), { numbers: [1, 3, 2, 4], reordered: 2, confusing: false });
  // Adlardan biri tanınmazsa listedeki sıra korunur; başlıktaki numaralar adlardan önce gelir.
  assert.deepEqual(assignNumbers(['Bilinmeyen', ...titles.slice(1)], names).numbers, [1, 2, 3, 4]);
  assert.deepEqual(assignNumbers(['2. Haşr', '1. Âl-i İmrân'], names).numbers, [2, 1]);
});

test('kuran-progress: en son bakılan sekme; hiç bakılmadıysa canlı yayın', () => {
  const tabOf = raw => progress.normalizeStore(raw).tab;
  assert.equal(tabOf(null), 'canli');
  ['canli', 'sure', 'cuz'].forEach(tab => assert.equal(tabOf({ v: 1, list: 'cuz', tab }), tab));
  // `tab` alanı olmayan eski kayıtlar: sure eskiden varsayılandı, dinlenmediyse seçim sayılmaz.
  assert.equal(tabOf({ v: 1, list: 'sure', tab: 'bozuk' }), 'canli');
  assert.equal(tabOf({ v: 1, list: 'sure', lists: { sure: { items: { abc: { t: 12 } } } } }), 'sure');
  assert.equal(tabOf({ v: 1, list: 'cuz-ali-turan' }), 'cuz');
});
