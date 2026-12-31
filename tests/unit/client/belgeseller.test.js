'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { BELGESEL_GRUPLARI } = require('../../../scripts/data/belgesel-gruplari');
const { buildGroup, findUnreviewed, isPlayable } = require('../../../scripts/import-belgeseller');
const { colorOfPixels } = require('../../../scripts/cover-color');
const { ACCOUNT_DATA_LIMITS } = require('../../../src/server/modules/accounts/account.models');
const { TEFEKKUR_DOCUMENTARIES } = require('../../../src/server/modules/activity/activity.service');

const projectRoot = path.join(__dirname, '../../..');
const readJson = file => JSON.parse(fs.readFileSync(path.join(projectRoot, 'public', file), 'utf8'));
const readClient = file => fs.readFileSync(path.join(projectRoot, 'src/client/features', file), 'utf8');

// İstemci dosyaları klasik betik olduğundan Node'da sahte bir `window` ile yüklenir.
const window = {};
const context = vm.createContext({ window });
['tefekkur-core.js', 'tefekkur-kuran-progress.js', 'tefekkur-seri-progress.js'].forEach(file => {
  vm.runInContext(readClient(`tefekkur/${file}`), context);
});
const { SECTIONS, seriProgress } = window.RoTaKipTefekkur;
// vm bağlamındaki nesnelerin prototipi farklıdır; karşılaştırma düz nesnelerle yapılır.
const plain = value => JSON.parse(JSON.stringify(value));

const data = readJson('belgeseller.json');
const groups = plain(SECTIONS.belgesel.gruplar);
const slugs = Object.keys(groups);

test('belgeseller: grup listesi istemcide, scriptte, veri dosyasında ve sunucuda aynıdır', () => {
  assert.equal(slugs.length, 19);
  assert.deepEqual(BELGESEL_GRUPLARI.map(group => group.key), slugs);
  assert.deepEqual(Object.keys(data.seriler), slugs.map(slug => `belgesel-${slug}`));
  assert.deepEqual(TEFEKKUR_DOCUMENTARIES, slugs);
  assert.deepEqual(plain(SECTIONS.belgesel.basliklar).flatMap(({ gruplar }) => gruplar), slugs);
  const adminSource = readClient('site-activity-admin/site-activity-admin.js');
  BELGESEL_GRUPLARI.forEach(({ key, baslik, kanal = 'TRT Belgesel' }) => {
    assert.equal(groups[key], baslik);
    assert.equal(data.seriler[`belgesel-${key}`].baslik, baslik);
    assert.equal(data.seriler[`belgesel-${key}`].kanalAdi, kanal);
    assert.ok(seriProgress.isSeriesKey(`belgesel-${key}`));
    assert.ok(adminSource.includes(`: '${baslik.replaceAll('\'', '\\\'')}'`), baslik);
  });
});

test('belgeseller.json: tanımdaki videolar eksiksiz ve sıralı, videolar tekil', () => {
  const seen = new Set();
  BELGESEL_GRUPLARI.forEach(({ key, videolar, haric = {} }) => {
    const { items } = data.seriler[`belgesel-${key}`];
    assert.deepEqual(items.map(item => item.videoId), Object.keys(videolar), key);
    items.forEach((item, index) => {
      assert.equal(item.no, index + 1);
      assert.match(item.videoId, /^[\w-]{11}$/);
      assert.ok(!seen.has(item.videoId), item.videoId);
      seen.add(item.videoId);
      assert.ok(!Object.hasOwn(haric, item.videoId), item.videoId);
      assert.equal(item.baslik, videolar[item.videoId].baslik);
      assert.ok(item.etiket && item.sureSaniye > 0);
      assert.equal(seriProgress.episodeLabel(item), item.etiket);
    });
  });
});

test('belgeseller: kartın katları kapağın rengindedir', () => {
  Object.values(data.seriler).forEach(({ baslik, renk }) => assert.match(renk, /^hsl\(\d{1,3} \d{1,2}% \d{1,2}%\)$/, baslik));
  // Siyah ve beyaz tona karışmaz; çoğunluktaki canlı renk kazanır, doygunluğu sınırlanır.
  assert.equal(colorOfPixels([255, 0, 0, 255, 0, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255]), 'hsl(0 38% 50%)');
  assert.equal(colorOfPixels([0, 0, 0, 128, 128, 128]), 'hsl(0 0% 50%)');
});

test('belgeseller: grubun adresi ile kayıt anahtarı birbirine çevrilir', () => {
  assert.equal(seriProgress.seriesOfRoute({ view: 'seri', bolum: 'belgesel', mod: 'deniz' }), 'belgesel-deniz');
  assert.deepEqual(plain(seriProgress.routeOf('belgesel-deniz')), { view: 'seri', bolum: 'belgesel', mod: 'deniz' });
  assert.equal(seriProgress.isMember('belgesel', 'deniz'), true);
  ['', 'sozler', 'constructor', null, undefined].forEach(value => assert.equal(seriProgress.isMember('belgesel', value), false));
  assert.equal(seriProgress.isMember('siyer', 'deniz'), false);
  assert.equal(seriProgress.parentOf('belgesel-olmayan'), null);
  assert.equal(seriProgress.parentOf('podcast'), null);
  assert.equal(seriProgress.bookOf('belgesel-deniz'), '');
});

test('belgeseller: bütün serilerin kaydı doğrulamadan geçer, hesaba eşitlenen boyutu aşmaz', () => {
  const store = seriProgress.emptyStore();
  const all = ['belgeseller.json', 'risale-dinle.json', 'podcast.json', 'video-serileri.json', 'esma-videolari.json', 'iman-sartlari.json', 'otuz-uc-pencere.json', '40lar.json', 'asr-i-saadet.json'].flatMap(file => Object.entries(readJson(file).seriler));
  all.forEach(([key, { items }]) => {
    const list = seriProgress.ensureSeries(store, key);
    items.forEach(item => { list.items[item.videoId] = { t: 1234, done: true, at: 1798000000000 }; });
  });
  const saved = plain(seriProgress.normalizeStore(plain(store)));
  assert.equal(Object.keys(saved.lists).length, all.length);
  assert.ok(Buffer.byteLength(JSON.stringify(saved)) < ACCOUNT_DATA_LIMITS['tefekkur-seri'] * 0.75);
});

test('import-belgeseller: oynatılamayan atlanır, etiket yoksa numara yazar, yeni videolar bildirilir', () => {
  const video = change => ({ status: { embeddable: true, privacyStatus: 'public' }, contentDetails: { duration: 'PT1M5S' }, ...change });
  assert.equal(isPlayable(video()), true);
  assert.equal(isPlayable(undefined), false);
  assert.equal(isPlayable(video({ status: { embeddable: false, privacyStatus: 'public' } })), false);
  assert.equal(isPlayable(video({ contentDetails: { duration: 'PT5S', regionRestriction: { blocked: ['TR'] } } })), false);
  assert.equal(isPlayable(video({ contentDetails: { duration: 'PT5S', regionRestriction: { allowed: ['DE'] } } })), false);

  const group = { baslik: 'Deneme', videolar: { a: { baslik: 'A', belgesel: 'Kurt' }, b: { baslik: 'B' }, c: { baslik: 'C', konu: 'Konu' } }, haric: { d: 'fragman' } };
  const { built, skipped } = buildGroup(group, new Map([['a', video()], ['c', video()]]));
  assert.deepEqual(built.items.map(({ no, videoId, etiket, konu, sureSaniye }) => [no, videoId, etiket, konu, sureSaniye]), [
    [1, 'a', 'Kurt', '', 65],
    [2, 'c', '2. Video', 'Konu', 65]
  ]);
  assert.deepEqual(skipped, ['B (b)']);
  // Kapak yalnız oynatılabilen bir videodansa yazılır.
  assert.equal(built.kapak, undefined);
  assert.equal(buildGroup({ ...group, kapak: 'b' }, new Map([['a', video()]])).built.kapak, undefined);
  assert.equal(buildGroup({ ...group, kapak: 'a' }, new Map([['a', video()]])).built.kapak, 'a');
  const entry = videoId => ({ contentDetails: { videoId } });
  assert.deepEqual(findUnreviewed(group, ['a', 'd', 'e'].map(entry)), [entry('e')]);
});
