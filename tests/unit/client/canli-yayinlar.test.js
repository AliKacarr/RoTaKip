'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.join(__dirname, '../../..');
const window = {};
const context = vm.createContext({ window });
['core', 'kuran-progress', 'seri-progress', 'yayin'].forEach(name => {
  vm.runInContext(fs.readFileSync(path.join(projectRoot, `src/client/features/tefekkur/tefekkur-${name}.js`), 'utf8'), context);
});
const { SECTIONS, seriProgress, yayin } = window.RoTaKipTefekkur;
const plain = value => JSON.parse(JSON.stringify(value));
const readData = file => JSON.parse(fs.readFileSync(path.join(projectRoot, 'public', file), 'utf8'));

test('canlı yayınlar: adres ile seri anahtarı birbirini tutar, kitap ve grup adresleri etkilenmez', () => {
  Object.entries({ 'asr-canli': 'asr-i-saadet', 'kuran-canli': 'kuran', 'risale-canli': 'risale-dinle' }).forEach(([series, bolum]) => {
    const route = { view: 'seri', bolum, mod: 'canli' };
    assert.equal(seriProgress.isLive(series), true);
    assert.equal(seriProgress.liveSeriesOf(bolum), series);
    assert.deepEqual(plain(seriProgress.routeOf(series)), route);
    assert.equal(seriProgress.seriesOfRoute(route), series);
  });
  assert.equal(seriProgress.liveSeriesOf('mekke-medine'), '');
  assert.equal(seriProgress.isLive('risale-sozler'), false);
  assert.deepEqual(plain(seriProgress.routeOf('risale-sozler')), { view: 'seri', bolum: 'risale-dinle', mod: 'sozler' });
  assert.deepEqual(Object.keys(SECTIONS.kuran.sekmeler), ['canli', 'sure', 'cuz', 'kayitli']);
});

test('Kur\'an-ı Kerim yayını: cüzler sırayla, okuyucular cüz cüz değişerek', () => {
  const { listeler } = readData('kuran-videolari.json');
  const readers = Object.values(listeler).filter(list => list.tur === 'cuz');
  const items = yayin.khatmItems(listeler);
  assert.ok(readers.length > 1);
  assert.deepEqual(plain(items.map(item => item.baslik)), readers.flatMap(() => Array.from({ length: 30 }, (_value, index) => `${index + 1}. Cüz`)));
  // Her okuyucunun her cüzü döngüde bir kez, kendi adıyla yayınlanır.
  const names = new Map(readers.flatMap(list => list.items.map(item => [item.videoId, list.okuyucu])));
  assert.equal(new Set(items.map(item => item.videoId)).size, names.size);
  assert.ok(items.every(item => item.sureSaniye > 0 && seriProgress.episodeLabel(item) === names.get(item.videoId)));
  // Art arda iki cüz (hatim ve döngü geçişleri dahil) aynı okuyucudan gelmez.
  assert.ok(items.every((item, index) => item.etiket !== items[(index + 1) % items.length].etiket));
  assert.deepEqual(plain(yayin.khatmItems(undefined)), []);
});

test('Risale-i Nur yayını: bütün kitapların bütün bölümleri listedeki sırayla, kitabının adıyla', () => {
  const { seriler } = readData('risale-dinle.json');
  const books = SECTIONS['risale-dinle'].kitaplar;
  const items = yayin.libraryItems(seriler, books);
  assert.deepEqual(plain(items.map(item => item.videoId)), Object.keys(books).flatMap(slug => seriler[`risale-${slug}`].items.map(item => item.videoId)));
  assert.deepEqual([...new Set(items.map(item => item.etiket))], Object.values(books));
  assert.ok(items.every(item => item.sureSaniye > 0 && item.kanalAdi));
  assert.deepEqual(plain(yayin.libraryItems(undefined, books)), []);
});
