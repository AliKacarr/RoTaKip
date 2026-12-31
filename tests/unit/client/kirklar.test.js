'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { KIRKLAR } = require('../../../scripts/data/kirklar');
const { buildSeries } = require('../../../scripts/import-kirklar');
const { TEFEKKUR_FORTIES, TEFEKKUR_SECTIONS } = require('../../../src/server/modules/activity/activity.service');

const projectRoot = path.join(__dirname, '../../..');
const readClient = file => fs.readFileSync(path.join(projectRoot, 'src/client/features', file), 'utf8');
const window = {};
const context = vm.createContext({ window });
['tefekkur-core.js', 'tefekkur-kuran-progress.js', 'tefekkur-seri-progress.js'].forEach(file => {
  vm.runInContext(readClient(`tefekkur/${file}`), context);
});
const { SECTIONS, seriProgress } = window.RoTaKipTefekkur;
const plain = value => JSON.parse(JSON.stringify(value));
const tabs = plain(SECTIONS['40lar'].seriler);
const { seriler } = JSON.parse(fs.readFileSync(path.join(projectRoot, 'public/40lar.json'), 'utf8'));

test('40lar: üç seri istemcide, tanımda, veride ve sunucuda aynı adla, aynı sıradadır', () => {
  assert.deepEqual(Object.entries(tabs), KIRKLAR.map(({ key, baslik }) => [key, baslik]));
  assert.deepEqual(Object.keys(seriler), Object.keys(tabs));
  assert.deepEqual(TEFEKKUR_FORTIES, Object.keys(tabs));
  assert.equal(TEFEKKUR_SECTIONS.has('40lar'), true);
  const adminSource = readClient('site-activity-admin/site-activity-admin.js');
  Object.entries(tabs).forEach(([key, baslik]) => assert.ok(adminSource.includes(`'${key}': '${baslik}'`), key));
});

test('40lar.json: bölümler tanımdaki sırayla, numaralar kesintisiz, videolar tekil', () => {
  KIRKLAR.forEach(({ key, bolumler }) => {
    const { items } = seriler[key];
    assert.deepEqual(items.map(item => [item.videoId, item.baslik, item.konu]), bolumler);
    assert.deepEqual(items.map(item => item.no), items.map((_item, index) => index + 1));
    assert.ok(items.every(item => /^[\w-]{11}$/.test(item.videoId) && item.baslik && item.sureSaniye > 0));
  });
  const ids = Object.values(seriler).flatMap(({ items }) => items.map(item => item.videoId));
  assert.equal(new Set(ids).size, ids.length);
});

test('40lar: serinin adresi ile kayıt anahtarı birbirine çevrilir, öteki seriler karışmaz', () => {
  assert.equal(seriProgress.seriesOfRoute({ view: 'seri', bolum: '40lar', mod: '40-hadise' }), '40-hadise');
  assert.deepEqual(plain(seriProgress.routeOf('40-hadise')), { view: 'seri', bolum: '40lar', mod: '40-hadise' });
  assert.equal(seriProgress.isSeriesKey('40-oncu'), true);
  ['podcast', '40lar', 'hadis', ''].forEach(key => assert.equal(seriProgress.parentOf(key), null, key));
  assert.equal(seriProgress.parentOf('risale-sozler').section, 'risale-dinle');
});

test('40lar araması: ad, konu ve numara', () => {
  const { items } = seriler['40-hadise'];
  const found = query => plain(seriProgress.searchEpisodes(items, query)).map(index => items[index].no);
  assert.deepEqual(found('38. bölüm'), [38]);
  assert.deepEqual(found('veda'), [40]);
  assert.deepEqual(found('ganimet'), [31]);
});

test('import-kirklar: oynatılamayan atlanır, numaralar kaymaz', () => {
  const video = { status: { embeddable: true, privacyStatus: 'public' }, contentDetails: { duration: 'PT2M' } };
  const { built, skipped } = buildSeries({ baslik: 'Bir', bolumler: [['a', 'A', 'Konu'], ['b', 'B', ''], ['c', 'C', '']] }, new Map([['a', video], ['c', video]]));
  assert.deepEqual(built.items.map(({ no, videoId, konu, sureSaniye }) => [no, videoId, konu, sureSaniye]), [[1, 'a', 'Konu', 120], [3, 'c', '', 120]]);
  assert.deepEqual(skipped, ['B (b)']);
});
