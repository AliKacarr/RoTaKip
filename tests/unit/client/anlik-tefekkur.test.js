'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { TEFEKKURLER } = require('../../../scripts/data/anlik-tefekkur');
const { buildItems, buildVerse } = require('../../../scripts/import-anlik-tefekkur');
const { ACCOUNT_DATA_LIMITS } = require('../../../src/server/modules/accounts/account.models');

const projectRoot = path.join(__dirname, '../../..');
const window = {};
const context = vm.createContext({ window });
['tefekkur-core.js', 'tefekkur-anlik.js'].forEach(file => {
  if (file === 'tefekkur-anlik.js') window.RoTaKipTefekkur.createStage = () => ({});
  vm.runInContext(fs.readFileSync(path.join(projectRoot, 'src/client/features/tefekkur', file), 'utf8'), context);
});
const { anlik } = window.RoTaKipTefekkur;
const { items } = JSON.parse(fs.readFileSync(path.join(projectRoot, 'public/anlik-tefekkur.json'), 'utf8'));

test('anlik-tefekkur.json: tanımdaki videolar sırayla, her birinin ayeti ve meali vardır', () => {
  assert.deepEqual(items.map(({ key, videoId, baslik }) => ({ key, videoId, baslik })), TEFEKKURLER.map(({ key, videoId, baslik }) => ({ key, videoId, baslik })));
  assert.equal(new Set(items.map(({ key }) => key)).size, items.length);
  items.forEach(({ key, sureSaniye, kapak, kanalAdi, ayet }) => {
    assert.ok(anlik.isKey(key), key);
    assert.ok(sureSaniye > 0 && sureSaniye <= 120 && kapak && kanalAdi, key);
    assert.ok(ayet.ar.length && ayet.ar.every(Boolean) && ayet.meal, key);
    assert.match(ayet.kaynak, /^\S+( \S+)? Suresi, \d+(\. ayet|-\d+\. ayetler)$/u);
  });
});

test('anlık tefekkür: gün boyunca aynı, sonraki açılışta sıradaki; açılmayan günler atlanmaz', () => {
  const [first, second] = items;
  assert.equal(anlik.pickToday(items, { key: first.key, gun: '2026-12-26' }, '2026-12-26'), first);
  assert.equal(anlik.pickToday(items, { key: first.key, gun: '2026-12-26' }, '2026-12-27'), second);
  assert.equal(anlik.pickToday(items, { key: first.key, gun: '2026-12-26' }, '2027-01-09'), second);
  assert.equal(anlik.pickToday(items, { key: items.at(-1).key, gun: '2026-12-26' }, '2026-12-27'), first);
  // İlk açılışta ve bozuk kayıtta listenin başından başlanır.
  assert.equal(anlik.pickToday(items, null, '2026-12-26'), first);
  assert.equal(anlik.pickToday(items, { key: 'olmayan', gun: '2026-12-26' }, '2026-12-26'), first);
  // Gün İstanbul'a göre değişir.
  assert.equal(anlik.dayKey(new Date('2026-12-26T21:30:00Z')), '2026-12-27');
  assert.equal(anlik.isKey('<script>'), false);
});

test('hediyeler: kutu açılana kadar kapalı, yeniden verilince yine kapalı; en yenisi başta listelenir', () => {
  assert.equal(anlik.isWrapped(undefined), true);
  assert.equal(anlik.isWrapped({ gun: '2026-12-26' }), true);
  assert.equal(anlik.isWrapped({ gun: '2026-12-26', acildi: '2026-12-26' }), false);
  assert.equal(anlik.isWrapped({ gun: '2026-12-26', acildi: '2026-12-29' }), false);
  assert.equal(anlik.isWrapped({ gun: '2027-02-10', acildi: '2026-12-26' }), true);
  const [first, second, third] = items;
  const gifts = { [first.key]: { gun: '2026-12-26', acildi: '2026-12-26' }, [second.key]: { gun: '2026-12-27' }, [third.key]: { gun: '2026-12-27' }, olmayan: { gun: '2026-12-28' } };
  assert.deepEqual(Array.from(anlik.giftList(items, gifts), ({ item }) => item.key), [third.key, second.key, first.key]);
  assert.equal(anlik.giftList(items, {}).length, 0);
  const full = Object.fromEntries(items.map(({ key }) => [key, { gun: '2026-12-26', acildi: '2026-12-26' }]));
  assert.ok(Buffer.byteLength(JSON.stringify(full)) < ACCOUNT_DATA_LIMITS['tefekkur-hediyeler'] / 2);
});

test('süre yazısı', () => {
  assert.deepEqual([70, 60, 38].map(anlik.durationText), ['1 dk 10 sn', '1 dk', '38 sn']);
});

test('import-anlik-tefekkur: oynatılamayan atlanır, meali bölünen ayet reddedilir', () => {
  const surah = { title: 'Nahl', ayat: [{ n: 67, ar: 'a', meal: 'A' }, { n: 68, ar: 'b', meal: 'B', mealTo: 69 }, { n: 69, ar: 'c', mealFrom: 68 }] };
  assert.deepEqual(buildVerse(surah, [16, 68, 69]), { ar: ['b', 'c'], meal: 'B', kaynak: 'Nahl Suresi, 68-69. ayetler' });
  assert.throws(() => buildVerse(surah, [16, 68]), /Meal bu aralığa uymuyor/);
  assert.throws(() => buildVerse(surah, [16, 67, 68]), /Meal bu aralığa uymuyor/);
  assert.throws(() => buildVerse(surah, [16, 69]), /Meal bu aralığa uymuyor/);
  assert.throws(() => buildVerse(surah, [16, 70]), /Eksik ayet/);
  const first = { title: 'Cuma', besmele: 'ayet-basi', ayat: [{ n: 1, ar: 'b1 b2 b3 b4 metin', meal: 'A' }] };
  assert.deepEqual(buildVerse(first, [62, 1]).ar, ['metin']);
  const definition = { key: 'a', videoId: 'x', baslik: 'A', ayet: [16, 67] };
  assert.deepEqual(buildItems([definition], new Map(), new Map([[16, surah]])), { items: [], skipped: ['A (x)'] });
});
