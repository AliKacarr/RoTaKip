'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { IMAN_SARTLARI } = require('../../../scripts/data/iman-sartlari');
const { buildSeries, findUnreviewed } = require('../../../scripts/import-iman-sartlari');
const { TEFEKKUR_TENETS } = require('../../../src/server/modules/activity/activity.service');

const projectRoot = path.join(__dirname, '../../..');
const readClient = file => fs.readFileSync(path.join(projectRoot, 'src/client/features', file), 'utf8');
const window = {};
const context = vm.createContext({ window });
['tefekkur-core.js', 'tefekkur-kuran-progress.js', 'tefekkur-seri-progress.js', 'tefekkur-iman.js'].forEach(file => {
  vm.runInContext(readClient(`tefekkur/${file}`), context);
});
const { SECTIONS, seriProgress, iman } = window.RoTaKipTefekkur;
const plain = value => JSON.parse(JSON.stringify(value));
const tenets = plain(SECTIONS['iman-sartlari'].sartlar);
const { seriler } = JSON.parse(fs.readFileSync(path.join(projectRoot, 'public/iman-sartlari.json'), 'utf8'));

test('iman-sartlari: altı şart istemcide, tanımda, veride ve sunucuda aynı adla, aynı sıradadır', () => {
  assert.deepEqual(Object.entries(tenets), IMAN_SARTLARI.map(({ key, baslik }) => [key, baslik]));
  assert.equal(IMAN_SARTLARI.length, 6);
  assert.deepEqual(Object.keys(seriler), Object.keys(tenets).map(key => `iman-${key}`));
  assert.deepEqual(TEFEKKUR_TENETS, Object.keys(tenets));
  // Satırdaki Âmentü ibaresi her şartta vardır.
  assert.deepEqual(Object.keys(iman.AMENTU), Object.keys(tenets));
  const adminSource = readClient('site-activity-admin/site-activity-admin.js');
  Object.entries(tenets).forEach(([key, baslik]) => {
    assert.equal(seriler[`iman-${key}`].baslik, baslik);
    assert.ok(adminSource.includes(`${key}: '${baslik.replaceAll('\'', '\\\'')}'`), baslik);
  });
});

test('iman-sartlari: şartın adresi ile kayıt anahtarı birbirine çevrilir', () => {
  assert.equal(seriProgress.seriesOfRoute({ view: 'seri', bolum: 'iman-sartlari', mod: 'ahiret' }), 'iman-ahiret');
  assert.deepEqual(plain(seriProgress.routeOf('iman-ahiret')), { view: 'seri', bolum: 'iman-sartlari', mod: 'ahiret' });
  assert.equal(seriProgress.parentOf('iman-sartlari'), null);
  // Benzer adlı Risale kitabı karışmaz.
  assert.equal(seriProgress.parentOf('risale-iman-ve-kufur-muvazeneleri').section, 'risale-dinle');
});

test('iman-sartlari.json: videolar tanımdaki sırayla, tekil; her şart Sözler Köşkü ile açılır', () => {
  const ids = Object.values(seriler).flatMap(({ items }) => items.map(item => item.videoId));
  assert.equal(new Set(ids).size, ids.length);
  IMAN_SARTLARI.forEach(({ key, videolar }) => {
    const { items } = seriler[`iman-${key}`];
    assert.deepEqual(items.map(item => item.videoId), Object.keys(videolar));
    assert.deepEqual(items.map(item => item.no), items.map((_item, index) => index + 1));
    assert.ok(items.every(item => /^[\w-]{11}$/.test(item.videoId) && item.baslik && item.sureSaniye > 0 && item.etiket === `${item.no}. Video`));
    assert.equal(items[0].kanalAdi, 'Sözler Köşkü');
    assert.ok(items.slice(1).every(item => item.kanalAdi === 'Feyyaz Tv'));
  });
});

test('import-iman-sartlari: oynatılamayan atlanır, hariç tutulan dizi bildirilmez', () => {
  const video = { status: { embeddable: true, privacyStatus: 'public' }, contentDetails: { duration: 'PT2M' }, snippet: { channelTitle: 'Kanal' } };
  const group = { key: 'bir', baslik: 'Bir', videolar: { a: { baslik: 'A' }, b: { baslik: 'B' }, c: { baslik: 'C', konu: 'Konu' } }, haricBaslik: /Dizi/ };
  const { built, skipped } = buildSeries(group, new Map([['a', video], ['c', video]]));
  assert.equal(built.baslik, 'Bir');
  assert.deepEqual(built.items.map(({ no, videoId, etiket, konu }) => [no, videoId, etiket, konu]), [
    [1, 'a', '1. Video', ''],
    [2, 'c', '2. Video', 'Konu']
  ]);
  assert.deepEqual(skipped, ['B (b)']);
  const entry = (videoId, title) => ({ contentDetails: { videoId }, snippet: { title } });
  assert.deepEqual(findUnreviewed([group], [entry('a', 'A'), entry('x', 'Dizi 1'), entry('y', 'Yeni')]), [entry('y', 'Yeni')]);
});
