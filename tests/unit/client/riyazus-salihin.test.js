'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { RIYAZUS_SALIHIN } = require('../../../scripts/data/riyazus-salihin');
const { buildLessons, hadithText } = require('../../../scripts/import-riyazus-salihin');
const { TEFEKKUR_SECTIONS } = require('../../../src/server/modules/activity/activity.service');

const projectRoot = path.join(__dirname, '../../..');
const readClient = file => fs.readFileSync(path.join(projectRoot, 'src/client/features', file), 'utf8');
const window = {};
const context = vm.createContext({ window });
['tefekkur-core.js', 'tefekkur-kuran-progress.js', 'tefekkur-seri-progress.js'].forEach(file => {
  vm.runInContext(readClient(`tefekkur/${file}`), context);
});
const { SECTIONS, seriProgress } = window.RoTaKipTefekkur;
const { key, dersler } = RIYAZUS_SALIHIN;
const { items } = JSON.parse(fs.readFileSync(path.join(projectRoot, 'public/riyazus-salihin.json'), 'utf8')).seriler[key];

test('riyazus-salihin: bölüm istemcide, sunucuda ve yönetici panelinde kayıtlıdır', () => {
  assert.equal(SECTIONS[key].tur, 'riyaz');
  assert.equal(seriProgress.isSeriesKey(key), true);
  assert.equal(TEFEKKUR_SECTIONS.has(key), true);
  assert.ok(readClient('site-activity-admin/site-activity-admin.js').includes(`'${key}': 'Riyazüs Salihin'`));
});

test('riyazus-salihin.json: dersler tanımdaki sırayla, numaralar artar, videolar tekil', () => {
  assert.deepEqual(items.map(item => [item.no, item.videoId, item.baslik]), dersler.map(lesson => lesson.slice(0, 3)));
  assert.ok(items.every(item => /^[\w-]{11}$/.test(item.videoId) && item.baslik && item.sureSaniye > 0));
  assert.equal(new Set(items.map(item => item.videoId)).size, items.length);
  const numbers = items.map(item => item.no).filter(Boolean);
  assert.ok(numbers.every((no, index) => index === 0 || no > numbers[index - 1]));
  items.forEach(item => assert.equal(seriProgress.episodeLabel(item), item.no ? `${item.no}. Ders` : 'Özel Ders'));
  dersler.forEach(([, , title, first, last]) => assert.ok(!last || last > first, title));
});

test('riyazus-salihin araması: ders numarası, konu, konunun kaçıncı dersi ve hadis numarası', () => {
  const found = query => Array.from(seriProgress.searchEpisodes(items, query), index => items[index].no);
  assert.deepEqual(found('45'), [45]);
  assert.deepEqual(found('45. ders'), [45]);
  assert.deepEqual(found('kabir'), [182]);
  assert.deepEqual(found('zühd 3'), [149]);
  assert.deepEqual(found('545. hadis'), [170]);
  assert.deepEqual(found('550'), [170]);
  assert.deepEqual(found('olmayan'), []);
});

test('import-riyazus-salihin: hadis metni ve oynatılamayan ders', () => {
  assert.deepEqual([hadithText(), hadithText(53), hadithText(24, 25), hadithText(545, 553)], ['', '53. hadis', '24 ve 25. hadisler', '545–553. hadisler']);
  const video = { status: { embeddable: true, privacyStatus: 'public' }, contentDetails: { duration: 'PT2M' } };
  const { built, skipped } = buildLessons({ baslik: 'Bir', kanalAdi: 'K', dersler: [[1, 'a', 'A', 5], [2, 'b', 'B'], [0, 'c', 'C']] }, new Map([['a', video], ['c', video]]));
  assert.deepEqual(built.items.map(item => [item.no, item.videoId, item.konu, item.etiket, item.sureSaniye]), [[1, 'a', '5. hadis', '1. Ders', 120], [0, 'c', '', 'Özel Ders', 120]]);
  assert.deepEqual(skipped, ['B (b)']);
});
