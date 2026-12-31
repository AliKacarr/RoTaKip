'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { buildEpisodes, cleanSeriesTitle } = require('../../../scripts/import-video-serileri');

const projectRoot = path.join(__dirname, '../../..');
const readClient = file => fs.readFileSync(path.join(projectRoot, 'src/client/features/tefekkur', file), 'utf8');

// İstemci dosyaları klasik betik olduğundan Node'da sahte bir `window` ile yüklenir.
const window = {};
const context = vm.createContext({ window });
['tefekkur-core.js', 'tefekkur-kuran-progress.js', 'tefekkur-seri-progress.js'].forEach(file => {
  vm.runInContext(readClient(file), context);
});
const { SECTIONS, kuranProgress, seriProgress } = window.RoTaKipTefekkur;
// vm bağlamındaki nesnelerin prototipi farklıdır; karşılaştırma düz nesnelerle yapılır.
const plain = value => JSON.parse(JSON.stringify(value));

const data = JSON.parse(fs.readFileSync(path.join(projectRoot, 'public/video-serileri.json'), 'utf8'));

test('seri-progress: bozuk kayıt varsayılana döner, geçerli alanlar korunur', () => {
  assert.deepEqual(plain(seriProgress.normalizeStore(null)), { v: 1, autoNext: true, lists: {} });
  assert.deepEqual(plain(seriProgress.normalizeStore({ v: 99, autoNext: false })), { v: 1, autoNext: true, lists: {} });

  const store = seriProgress.normalizeStore({
    v: 1,
    autoNext: false,
    lists: {
      siyer: { current: 'abc', items: { abc: { t: '42.7', done: 'evet', at: 5 }, bad: null } },
      'dort-halife': 'bozuk',
      'Geçersiz Anahtar': { current: 'x' }
    }
  });
  assert.equal(store.autoNext, false);
  assert.deepEqual(Object.keys(store.lists), ['siyer', 'dort-halife']);
  assert.deepEqual(plain(store.lists.siyer.items), { abc: { t: 42, done: false, at: 5 } });
  assert.equal(store.lists['dort-halife'].current, '');
});

test('seri-progress: serilerin kaydı ayrıdır, geçersiz anahtar için kayıt açılmaz', () => {
  const store = seriProgress.emptyStore();
  seriProgress.ensureSeries(store, 'siyer').current = 'abc';
  assert.equal(seriProgress.ensureSeries(store, 'siyer').current, 'abc');
  assert.equal(seriProgress.ensureSeries(store, 'dort-halife').current, '');
  assert.equal(seriProgress.ensureSeries(store, '__proto__'), null);
  // Nesnenin kalıtımla gelen alanları kayıt sanılmaz.
  assert.deepEqual(plain(seriProgress.ensureSeries(store, 'constructor').items), {});
  assert.equal(seriProgress.hasProgress(seriProgress.ensureSeries(store, 'siyer')), true);
  assert.equal(seriProgress.hasProgress(seriProgress.ensureSeries(store, 'dort-halife')), false);
});

test('seri-progress: fragman bölüm sayılmaz ama seri fragmanla açılır', () => {
  const { items } = data.seriler['dort-halife'];
  const store = seriProgress.emptyStore();
  const series = seriProgress.ensureSeries(store, 'dort-halife');
  assert.equal(seriProgress.episodeLabel(items[0]), 'Fragman');
  assert.equal(seriProgress.episodeLabel(items[1]), '1. Bölüm');
  assert.equal(seriProgress.episodes(items).length, 4);
  assert.equal(kuranProgress.resumeIndex(items, series), 0);

  // Fragman bitince ilerleme 0 kalır, kalınan yer ilk bölüme geçer.
  series.items[items[0].videoId] = kuranProgress.markCompleted(null, 1);
  series.current = items[1].videoId;
  assert.equal(kuranProgress.completedCount(seriProgress.episodes(items), series), 0);
  assert.equal(kuranProgress.resumeIndex(items, series), 1);
});

test('seri-progress: tanıtım videosunun veride etiketi varsa "Fragman" yerine o yazar', () => {
  const [intro, first] = data.seriler['kirmizi-asa'].items;
  assert.equal(seriProgress.episodeLabel(intro), 'Tanıtım');
  assert.equal(seriProgress.episodeLabel(first), '1. Bölüm');
  assert.equal(seriProgress.episodes(data.seriler['kirmizi-asa'].items).length, 7);
});

test('video-serileri.json: Siyer 11, Dört Halife 5, Kırmızı Asa 8 video; numaralar sıralı, videolar tekil', () => {
  assert.deepEqual(Object.keys(data.seriler), ['siyer', 'dort-halife', 'kirmizi-asa']);
  assert.equal(data.seriler.siyer.items.length, 11);
  assert.equal(data.seriler['dort-halife'].items.length, 5);
  assert.deepEqual(data.seriler.siyer.items.map(item => item.no), Array.from({ length: 11 }, (_value, index) => index + 1));
  assert.deepEqual(data.seriler['dort-halife'].items.map(item => [item.no, item.tanitim === true]), [[0, true], [1, false], [2, false], [3, false], [4, false]]);
  assert.deepEqual(data.seriler['kirmizi-asa'].items.map(item => [item.no, item.tanitim === true]), Array.from({ length: 8 }, (_value, index) => [index, index === 0]));

  const seen = new Set();
  Object.values(data.seriler).forEach(series => {
    assert.ok(series.kanalAdi.length > 0);
    series.items.forEach(item => {
      assert.match(item.videoId, /^[\w-]{11}$/);
      assert.ok(item.baslik.length > 0 && item.konu.length > 0, item.videoId);
      assert.ok(item.sureSaniye > 0, item.videoId);
      assert.equal(seen.has(item.videoId), false, item.videoId);
      seen.add(item.videoId);
    });
  });
});

test('her serinin istemcide bölümü, ana listede kutusu ve sunucuda izinli kaydı vardır', () => {
  const { TEFEKKUR_SECTIONS, TEFEKKUR_SIYER } = require('../../../src/server/modules/activity/activity.service');
  const fragment = fs.readFileSync(path.join(projectRoot, 'public/fragments/tefekkur.html'), 'utf8');
  // Podcast aynı sayfayı kullanır ama verisi ayrıdır (podcast.test.js). Siyer ve Dört Halife tek bölümün iki sekmesidir.
  const sections = Object.keys(SECTIONS).filter(key => key === 'siyer' || (SECTIONS[key].kind === 'seri' && !SECTIONS[key].tur));
  const tabs = Object.keys(SECTIONS.siyer.seriler);
  assert.deepEqual(sections.flatMap(key => (key === 'siyer' ? tabs : key)), Object.keys(data.seriler));
  assert.deepEqual(TEFEKKUR_SIYER, tabs);
  tabs.forEach(key => {
    assert.deepEqual(plain(seriProgress.routeOf(key)), { view: 'seri', bolum: 'siyer', mod: key });
    assert.equal(seriProgress.seriesOfRoute({ view: 'seri', bolum: 'siyer', mod: key }), key);
  });
  sections.forEach(key => {
    assert.equal(seriProgress.isSeriesKey(key), true, key);
    assert.equal(TEFEKKUR_SECTIONS.has(key), true, key);
    assert.match(fragment, new RegExp(`class="tefekkur-section-row" data-section="${key}"`));
  });
});

test('import-video-serileri: YouTube başlığı sadeleşir', () => {
  assert.equal(cleanSeriesTitle('Uhud Savaşı - Yapay Zeka Görselli Siyer Serisi - EY RESUL - Bölüm 7'), 'Uhud Savaşı');
  assert.equal(cleanSeriesTitle('Hz. Ömer’in Hayatı - Yapay Zeka Canlandırmalı 4 Halife Serisi B2'), 'Hz. Ömer’in Hayatı');
  assert.equal(cleanSeriesTitle('Yapay Zeka Serisi - Bölüm 1'), 'Yapay Zeka Serisi - Bölüm 1');
});

test('import-video-serileri: oynatılamayan video atlanır, numaralar kaymaz', () => {
  const entry = (videoId, title) => ({ contentDetails: { videoId }, snippet: { title } });
  const video = (embeddable = true) => ({ status: { embeddable, privacyStatus: 'public' }, contentDetails: { duration: 'PT10M5S' } });
  const { items, skipped, untitled } = buildEpisodes(
    [entry('t', 'Fragman'), entry('a', 'Bir'), entry('b', 'İki'), entry('c', 'Üç')],
    new Map([['t', video()], ['a', video()], ['b', video(false)], ['c', video()]]),
    { t: { baslik: 'Tanıtım', konu: 'Konu', tanitim: true, etiket: 'Tanıtım' }, a: { baslik: 'Birinci', konu: 'Konu', etiket: 'Yok sayılır' } }
  );
  assert.deepEqual(items.map(item => [item.no, item.baslik, item.sureSaniye]), [[0, 'Tanıtım', 605], [1, 'Birinci', 605], [3, 'Üç', 605]]);
  assert.deepEqual(items.map(item => item.etiket), ['Tanıtım', undefined, undefined]);
  assert.deepEqual(skipped, ['İki']);
  assert.deepEqual(untitled, ['Üç']);
});
