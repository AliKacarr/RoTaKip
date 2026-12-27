'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { ACCOUNT_DATA_LIMITS } = require('../../../src/server/modules/accounts/account.models');

const clientRoot = path.join(__dirname, '../../../src/client/features/tefekkur');
const window = {};
const context = vm.createContext({ window });
['tefekkur-core.js', 'tefekkur-kuran-progress.js', 'tefekkur-nur-progress.js'].forEach(file => {
  vm.runInContext(fs.readFileSync(path.join(clientRoot, file), 'utf8'), context);
});
const N = window.RoTaKipTefekkur.nurProgress;
const plain = value => JSON.parse(JSON.stringify(value));
const bolum = 'nur-penceresi';

test('nur-penceresi: adres görünüme çevrilir, geçersiz değer kategorilere döner', () => {
  assert.deepEqual(plain(N.routeFor()), { view: 'nur', bolum });
  assert.deepEqual(plain(N.routeFor('kitaplar')), { view: 'nur', bolum });
  assert.deepEqual(plain(N.routeFor('konular')), { view: 'nur', bolum, mod: 'konular' });
  assert.deepEqual(plain(N.routeFor('kitap.sozler.birinci-soz')), { view: 'nur-liste', bolum, mod: 'kitap.sozler.birinci-soz' });
  assert.deepEqual(plain(N.routeFor('ara', ' haşir ')), { view: 'nur-liste', bolum, mod: 'ara', ara: 'haşir' });
  ['ara', 'kitap', 'toString', '<script>', null].forEach(mod => assert.deepEqual(plain(N.routeFor(mod)), { view: 'nur', bolum }));
  assert.equal(window.RoTaKipTefekkur.SECTIONS[bolum].kind, 'nur');
});

test('nur-penceresi: listeden bir üst kademeye, en üstten kategorinin sekmesine dönülür', () => {
  assert.deepEqual(plain(N.parentOf(N.routeFor('hoca.halil-dulgar'))), { view: 'nur', bolum, mod: 'hocalar' });
  assert.deepEqual(plain(N.parentOf(N.routeFor('kitap.sozler'))), { view: 'nur', bolum });
  assert.equal(N.parentOf(N.routeFor('kitap.sozler.birinci-soz')).mod, 'kitap.sozler');
  assert.equal(N.parentOf(N.routeFor('bizden.soru-cevap.sorularla-sozler.birinci-soz')).mod, 'bizden.soru-cevap.sorularla-sozler');
  assert.deepEqual(plain(N.parentOf(N.routeFor('ara', 'haşir'))), { view: 'nur', bolum });
  assert.equal(N.topOf('kitap.sozler.birinci-soz'), 'kitap.sozler');
});

test('nur-penceresi: kaldığınız yer kaydı son videolarla sınırlıdır ve hesaba sığar', () => {
  let store = plain(N.emptyStore());
  const item = index => ({ videoId: `v${String(index).padStart(10, '0')}`, baslik: `Video ${index}`, sureSaniye: 600, hoca: 'Halil Dülgar' });
  for (let index = 0; index < N.MAX_ITEMS + 50; index += 1) {
    store = N.remember(store, item(index), { t: 3000, done: false, at: 1800000000000 + index }, N.routeFor('konu.sabir'));
  }
  const saved = plain(store);
  assert.equal(Object.keys(saved.items).length, N.MAX_ITEMS);
  assert.ok(!saved.items[item(0).videoId]);
  assert.deepEqual(saved.last, { ...item(N.MAX_ITEMS + 49), mod: 'konu.sabir' });
  assert.ok(Buffer.byteLength(JSON.stringify(saved)) < ACCOUNT_DATA_LIMITS['tefekkur-nur'] * 0.75);
  assert.deepEqual(plain(N.normalizeStore(saved)), saved);
});

test('nur-penceresi: bozuk kayıt varsayılana döner', () => {
  const empty = plain(N.emptyStore());
  [null, 'x', { v: 2 }, { v: 1, last: { videoId: 'a', baslik: 'b', mod: 'toString' }, items: { a: 1 } }]
    .forEach(raw => assert.deepEqual(plain(N.normalizeStore(raw)), empty));
});

test('nur-penceresi: kitaptan açılan bölüm yarım kalan, yoksa sıradaki videoyla başlar', () => {
  const items = ['a', 'b', 'c'].map(videoId => ({ videoId }));
  const pick = entries => N.resumeItem(items, entries)?.videoId;
  const done = at => ({ t: 0, done: true, at });
  assert.equal(pick({}), 'a');
  assert.equal(pick({ a: { t: 40, done: false, at: 1 }, b: { t: 90, done: false, at: 2 } }), 'b');
  assert.equal(pick({ b: done(2) }), 'c');
  assert.equal(pick({ b: done(1), c: done(2) }), 'a');
  assert.equal(pick({ a: done(1), b: done(2), c: done(3) }), 'a');
  assert.equal(N.resumeItem([], {}), null);
});
