'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { buildItems } = require('../../../scripts/import-esma-videolari');
const { extractYoutubeVideoId } = require('../../../src/server/shared/youtube-links');

const projectRoot = path.join(__dirname, '../../..');
const readJson = file => JSON.parse(fs.readFileSync(path.join(projectRoot, 'public', file), 'utf8'));

// İstemci dosyaları klasik betik olduğundan Node'da sahte bir `window` ile yüklenir.
const window = {};
const context = vm.createContext({ window });
['tefekkur-core.js', 'tefekkur-kuran-progress.js', 'tefekkur-seri-progress.js'].forEach(file => {
  vm.runInContext(fs.readFileSync(path.join(projectRoot, 'src/client/features/tefekkur', file), 'utf8'), context);
});
const { SECTIONS, seriProgress } = window.RoTaKipTefekkur;

const names = readJson('esmaulhusna.json');
const { items } = readJson('esma-videolari.json').seriler['esma-izle'];
const numbersOf = item => item.isimler || [item.no];
const search = query => Array.from(seriProgress.searchNames(items, query)).flatMap(index => numbersOf(items[index]));

test('esma-videolari.json: 99 ismin hepsi sırayla vardır ve esmaulhusna.json ile aynıdır', () => {
  assert.equal(SECTIONS['esma-izle'].kind, 'seri');
  assert.deepEqual(items.flatMap(numbersOf), names.map(name => name.id));
  assert.equal(new Set(items.map(item => item.videoId)).size, items.length);
  items.forEach(item => {
    assert.ok(item.sureSaniye > 0 && item.kanalAdi, item.baslik);
    assert.equal(seriProgress.episodeLabel(item), item.etiket);
    numbersOf(item).forEach(number => {
      const name = names[number - 1];
      // Kaynak değişip script çalıştırılmadıysa burada görünür.
      assert.equal(extractYoutubeVideoId(name.esmaulhusna_video_url), item.videoId, name.esmaulhusna_name);
      assert.ok(item.arapca.includes(name.esmaulhusna_arabic), name.esmaulhusna_name);
      assert.ok(item.konu.includes(name.esmaulhusna_description), name.esmaulhusna_name);
      assert.ok(item.baslik.toLocaleUpperCase('tr').includes(name.esmaulhusna_name), name.esmaulhusna_name);
    });
  });
});

test('esma-izle: ilerleme isim sayısıyla ölçülür', () => {
  assert.equal(seriProgress.unitCount(items), 99);
  assert.equal(seriProgress.unitCount(items.filter(item => item.isimler?.includes(83))), 3);
  assert.equal(seriProgress.unitCount([]), 0);
});

test('esma-izle başlığı: her isim kendi Arapçasıyla eşleşir', () => {
  const pairs = items.flatMap(item => seriProgress.namePairs(item));
  assert.equal(pairs.length, 99);
  assert.deepEqual({ ...pairs[83] }, { name: 'Malikü\'l-Mülk', arabic: 'مَالِكُ الْمُلْكِ' });
  assert.equal(pairs[84].name, 'Zü\'l-Celali ve\'l-İkram');
});

test('esma-izle araması: ad, numara ve anlam', () => {
  assert.deepEqual(search('rahman'), [2]);
  assert.deepEqual(search('Er-Rahman'), [2]);
  assert.deepEqual(search('er rahman'), [2]);
  assert.deepEqual(search('mümin'), [7]);
  assert.deepEqual(search('70. isim'), [69, 70]);
  assert.deepEqual(search('muktedir'), [69, 70]);
  assert.deepEqual(search('7'), [7]);
  assert.ok(search('merhamet').includes(2));
  assert.deepEqual(search('zzz'), []);
});

test('import-esma-videolari: videosu aynı isimler birleşir, oynatılamayan atlanır', () => {
  const name = (id, title, videoId) => ({
    id, esmaulhusna_name: title, esmaulhusna_arabic: `ع${id}`, esmaulhusna_description: `Anlam ${id}.`, esmaulhusna_video_url: `https://youtu.be/${videoId}`
  });
  const video = { status: { embeddable: true, privacyStatus: 'public' }, contentDetails: { duration: 'PT2M' }, snippet: { channelTitle: 'Kanal' } };
  const { items: built, skipped } = buildItems([
    name(1, 'ER-RAHİM', 'aaaaaaaaaaa'),
    name(2, 'EL-KABIZ', 'bbbbbbbbbbb'),
    name(3, 'ZÜ\'L-CELALİ VE\'L-İKRAM', 'bbbbbbbbbbb'),
    name(4, 'EL-HADİ', 'ccccccccccc')
  ], new Map([['aaaaaaaaaaa', video], ['bbbbbbbbbbb', video]]));
  assert.deepEqual(built, [
    { no: 1, videoId: 'aaaaaaaaaaa', baslik: 'Er-Rahim', arapca: 'ع1', konu: 'Anlam 1.', sureSaniye: 120, etiket: '1. İsim', kanalAdi: 'Kanal' },
    {
      no: 2, videoId: 'bbbbbbbbbbb', baslik: 'El-Kabız ve Zü\'l-Celali ve\'l-İkram', arapca: 'ع2 · ع3',
      konu: 'El-Kabız: Anlam 2.\nZü\'l-Celali ve\'l-İkram: Anlam 3.', sureSaniye: 120, etiket: '2–3. İsim', kanalAdi: 'Kanal', isimler: [2, 3]
    }
  ]);
  assert.deepEqual(skipped, ['El-Hadi (ccccccccccc)']);
});
