'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// İstemci dosyası klasik betik olduğundan Node'da sahte bir `window` ile yüklenir.
const window = {};
vm.runInNewContext(fs.readFileSync(
  path.join(__dirname, '../../../src/client/features/tesbihat/tesbihat-kazalar-data.js'), 'utf8'
), { window });
const kaza = window.RoTaKipTesbihat.kazaData;
const plain = value => JSON.parse(JSON.stringify(value));
const NOW = Date.parse('2026-12-25T10:00:00+03:00');
const MINUTE = 60000;

test('kaza sayacı: − kılınanı, + borcu işler; art arda dokunuşlar tek kayıtta toplanır', () => {
  const state = kaza.emptyState();
  assert.equal(kaza.step(state, 'sabah', -1, NOW), false);
  kaza.setTo(state, 'sabah', 100, 'set', NOW - 60 * MINUTE);
  [0, 1000, 2000].forEach(offset => kaza.step(state, 'sabah', -1, NOW + offset));
  assert.equal(kaza.countOf(state, 'sabah'), 97);
  assert.deepEqual(plain(state.log).map(({ type, delta }) => [type, delta]), [['done', -3], ['set', 100]]);
  // Hemen ardından gelen ters dokunuş yanlış dokunuşu düzeltir; borç eklenmiş sayılmaz.
  kaza.step(state, 'sabah', 1, NOW + 3000);
  assert.equal(kaza.stats(state, NOW).total, 2);
  assert.equal(state.log[0].delta, -2);
  // Süre geçince ayrı kayıttır.
  kaza.step(state, 'sabah', 1, NOW + 10 * MINUTE);
  assert.deepEqual(plain(state.log).map(({ type, delta }) => [type, delta]), [['add', 1], ['done', -2], ['set', 100]]);
  assert.equal(kaza.countOf(state, 'sabah'), 99);
});

test('geri alınan kayıt sayıyı ve istatistiği düzeltir', () => {
  const state = kaza.emptyState();
  kaza.setTo(state, 'ogle', 10, 'set', NOW - 60 * MINUTE);
  kaza.step(state, 'ogle', -1, NOW);
  assert.equal(kaza.revert(state, state.log[0].id), true);
  assert.equal(kaza.countOf(state, 'ogle'), 10);
  assert.equal(kaza.stats(state, NOW).total, 0);
  assert.equal(kaza.revert(state, 'yok'), false);
});

test('istatistikler ay ve yıla göre ayrılır; oruç namaz vakitlerine karışmaz', () => {
  const state = kaza.emptyState();
  ['sabah', 'vitir', 'oruc'].forEach(key => kaza.setTo(state, key, 20, 'set', NOW - 900 * 24 * 60 * MINUTE));
  kaza.step(state, 'sabah', -1, Date.parse('2025-12-31T23:30:00+03:00'));
  kaza.step(state, 'sabah', -1, Date.parse('2026-01-01T00:30:00+03:00'));
  kaza.step(state, 'vitir', -1, NOW);
  kaza.step(state, 'oruc', -1, NOW);
  const stats = plain(kaza.stats(state, NOW));
  assert.deepEqual([stats.total, stats.year, stats.month], [3, 2, 1]);
  assert.deepEqual(stats.byYear, [{ label: '2026', value: 2 }, { label: '2025', value: 1 }]);
  assert.deepEqual(stats.others, [{ label: 'Oruç', unit: 'gün', value: 1, left: 19 }]);
});

test('kayıt okunurken bozuk ve tanınmayan alanlar atılır, geçerli kayıt aynen döner', () => {
  assert.deepEqual(plain(kaza.normalize('bozuk')), { counts: {}, done: {}, log: [], custom: [] });
  const state = kaza.emptyState();
  const { item } = kaza.addCustom(state, '  Adak   orucu ', NOW);
  kaza.setTo(state, item.id, 3, 'set', NOW);
  kaza.step(state, item.id, -1, NOW + 1000);
  assert.deepEqual(plain(kaza.normalize(plain(state))), plain(state));
  const dirty = plain(kaza.normalize({
    counts: { sabah: -4, ogle: '12', bilinmeyen: 9, aksam: 1e9 },
    custom: [{ id: '"><b', name: 'x' }, { id: 'k-a1', name: '   ' }],
    log: [{ id: 'a', key: 'sabah', type: 'done', delta: 'x', at: 1 }, null]
  }));
  assert.deepEqual(dirty, { counts: { ogle: 12, aksam: kaza.MAX_COUNT }, done: {}, log: [], custom: [] });
});

test('eklenen kazalar: aynı ad ve boş ad kabul edilmez, silinince kaydı kalmaz', () => {
  const state = kaza.emptyState();
  assert.ok(kaza.addCustom(state, ' ').error);
  assert.ok(kaza.addCustom(state, 'İKİNDİ').error);
  const { item } = kaza.addCustom(state, 'Tilavet secdesi', NOW);
  kaza.step(state, item.id, 1, NOW);
  kaza.removeCustom(state, item.id);
  assert.equal(kaza.isEmpty(state), true);
});

test('borç hesabı: süre, mezhep, adet günleri ve Ramazan', () => {
  const base = { gender: 'erkek', madhab: 'hanefi', startMode: 'date', pubertyDate: '2016-01-01', regularDate: '2017-01-01' };
  const calculate = input => plain(kaza.calculate({ ...base, ...input }, '2026-12-25'));
  assert.deepEqual(calculate({}), { days: 366, vitir: 366, fast: 0, total: 366 * 6 });
  assert.deepEqual(calculate({ madhab: 'safii' }), { days: 366, vitir: 0, fast: 0, total: 366 * 5 });
  assert.equal(calculate({ months: '6' }).days, 366 - 182);
  assert.equal(calculate({ startMode: 'age', birthDate: '2004-01-01', age: '12' }).days, 366);
  assert.equal(calculate({ gender: 'kadin', hayiz: '6', nifas: '40' }).days, 366 - 72 - 40);
  // Adet bilgisi erkek seçilince hesaba girmez.
  assert.equal(calculate({ hayiz: '6' }).days, 366);
  assert.equal(calculate({ ramadans: '2' }).fast, 60);
  // Düzenli başlama tarihi boşsa bugüne kadar sayılır.
  assert.equal(calculate({ pubertyDate: '2026-12-15', regularDate: '' }).days, 10);
});

test('borç hesabı: eksik ve çelişen bilgiler', () => {
  const calculate = input => plain(kaza.calculate({ startMode: 'date', ...input }, '2026-12-25'));
  assert.deepEqual(calculate({}), { missing: true });
  assert.deepEqual(calculate({ startMode: 'age', birthDate: '2000-01-01' }), { missing: true });
  assert.deepEqual(calculate({ ramadans: 1 }), { days: 0, vitir: 0, fast: 30, total: 0 });
  assert.ok(calculate({ pubertyDate: '2027-01-01' }).error);
  assert.ok(calculate({ pubertyDate: '2020-01-01', regularDate: '2019-01-01' }).error);
  assert.ok(calculate({ pubertyDate: '2020-01-01', regularDate: '2021-01-01', years: 5 }).error);
  assert.ok(calculate({ startMode: 'age', birthDate: '2020-01-01', age: 12 }).error);
});

test('hesap takibe aktarılınca kılınanlar korunur; girilmeyen kısma dokunulmaz', () => {
  const state = kaza.emptyState();
  kaza.setTo(state, 'sabah', 5, 'set', NOW - 60 * MINUTE);
  kaza.setTo(state, 'oruc', 7, 'set', NOW - 60 * MINUTE);
  kaza.step(state, 'sabah', -1, NOW);
  kaza.applyResult(state, { days: 100, vitir: 0, fast: 0 }, NOW + 1000);
  assert.equal(kaza.prayerDebt(state), 500);
  assert.equal(kaza.countOf(state, 'oruc'), 7);
  assert.equal(kaza.stats(state, NOW).total, 1);
  kaza.applyResult(state, { days: 0, vitir: 0, fast: 30 }, NOW + 2000);
  assert.equal(kaza.prayerDebt(state), 500);
  assert.equal(kaza.countOf(state, 'oruc'), 30);
});
