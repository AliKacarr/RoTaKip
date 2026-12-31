'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { ASR_I_SAADET } = require('../../../scripts/data/asr-i-saadet');
const { TEFEKKUR_MODES, TEFEKKUR_SECTIONS } = require('../../../src/server/modules/activity/activity.service');

const projectRoot = path.join(__dirname, '../../..');
const readClient = file => fs.readFileSync(path.join(projectRoot, 'src/client/features', file), 'utf8');
const window = {};
const context = vm.createContext({ window });
['core', 'kuran-progress', 'seri-progress', 'yayin'].forEach(name => vm.runInContext(readClient(`tefekkur/tefekkur-${name}.js`), context));
const { SECTIONS, seriProgress, yayin } = window.RoTaKipTefekkur;
const plain = value => JSON.parse(JSON.stringify(value));
const { items } = JSON.parse(fs.readFileSync(path.join(projectRoot, 'public/asr-i-saadet.json'), 'utf8')).seriler[ASR_I_SAADET.key];

// Üç bölüm: 100 + 200 + 300 sn; yayın 600 saniyede bir başa döner.
const small = [100, 200, 300].map((sureSaniye, index) => ({ no: index + 1, sureSaniye }));
const at = seconds => yayin.START_AT + seconds * 1000;

test('asr-i-saadet.json: 160 bölüm tanımdaki sırayla, numaralar kesintisiz, videolar tekil', () => {
  assert.equal(items.length, 160);
  assert.deepEqual(items.map(item => [item.videoId, item.baslik]), ASR_I_SAADET.bolumler);
  assert.deepEqual(items.map(item => item.no), items.map((_item, index) => index + 1));
  assert.equal(new Set(items.map(item => item.videoId)).size, items.length);
  assert.ok(items.every(item => /^[\w-]{11}$/.test(item.videoId) && item.baslik && item.sureSaniye > 0));
});

test('Asr-ı Saadet: sekmeler, kayıt anahtarı ve yönetici kayıtları birbirini tutar', () => {
  const tabs = plain(SECTIONS['asr-i-saadet'].seriler);
  assert.deepEqual(tabs, { canli: 'Canlı yayın', bolumler: 'Bölümler' });
  assert.equal(seriProgress.seriesOfRoute({ view: 'seri', bolum: 'asr-i-saadet', mod: 'bolumler' }), ASR_I_SAADET.key);
  assert.deepEqual(plain(seriProgress.routeOf('asr-canli')), { view: 'seri', bolum: 'asr-i-saadet', mod: 'canli' });
  assert.equal(TEFEKKUR_SECTIONS.has('asr-i-saadet'), true);
  const adminSource = readClient('site-activity-admin/site-activity-admin.js');
  Object.keys(tabs).forEach(key => {
    assert.equal(TEFEKKUR_MODES.has(key), true, key);
    assert.match(adminSource, new RegExp(`\\b${key}: '`));
  });
});

test('yayın: yayındaki bölüm saatten bulunur, sonuncudan sonra başa döner', () => {
  const onAir = seconds => plain(yayin.onAir(small, at(seconds)));
  assert.deepEqual(onAir(0), { index: 0, seconds: 0 });
  assert.deepEqual(onAir(150), { index: 1, seconds: 50 });
  assert.deepEqual(onAir(599 - 10), { index: 2, seconds: 289 });
  assert.deepEqual(onAir(600 * 7 + 150), { index: 1, seconds: 50 });
  // Başlangıçtan önceki saatte de akış sürer.
  assert.deepEqual(onAir(-450), { index: 1, seconds: 50 });
  // Bitmek üzere olan bölüm açılmaz.
  assert.deepEqual(onAir(97), { index: 1, seconds: 0 });
  assert.deepEqual(onAir(598), { index: 0, seconds: 0 });
  assert.equal(yayin.onAir([], at(0)), null);
});

test('yayın: bölüm bitince sıradakinin başı kaçmaz, çok geride kalan güncel ana alınır', () => {
  const after = (index, seconds) => plain(yayin.after(small, index, at(seconds)));
  assert.deepEqual(after(0, 99), { index: 1, seconds: 0 });
  assert.deepEqual(after(0, 160), { index: 1, seconds: 0 });
  assert.deepEqual(after(2, 620), { index: 0, seconds: 0 });
  assert.deepEqual(after(0, 250), { index: 1, seconds: 150 });
});

test('yayın akışı: saatler birbirini izler, listenin sonunda başa sarar', () => {
  const rows = yayin.programme(small, 1, at(150), 8);
  assert.deepEqual(plain(rows.map(({ index, startsAt }) => [index, (startsAt - yayin.START_AT) / 1000])), [[1, 100], [2, 300], [0, 600]]);
  // Yayının biraz gerisinde dinleyen, bir önceki bölümün satırını görür.
  assert.equal((yayin.programme(small, 1, at(310), 1)[0].startsAt - yayin.START_AT) / 1000, 100);
});
