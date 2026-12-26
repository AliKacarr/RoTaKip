'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { HARIC_DERSLER, PENCERELER } = require('../../../scripts/data/otuz-uc-pencere');
const { buildLessons, buildReading } = require('../../../scripts/import-otuz-uc-pencere');
const { ACCOUNT_DATA_LIMITS } = require('../../../src/server/modules/accounts/account.models');

const projectRoot = path.join(__dirname, '../../..');
const readClient = file => fs.readFileSync(path.join(projectRoot, 'src/client/features', file), 'utf8');
const window = {};
const context = vm.createContext({ window });
['tefekkur-core.js', 'tefekkur-kuran-progress.js', 'tefekkur-seri-progress.js', 'tefekkur-pencere.js'].forEach(file => {
  vm.runInContext(readClient(`tefekkur/${file}`), context);
});
const { pencere, seriProgress } = window.RoTaKipTefekkur;
const plain = value => JSON.parse(JSON.stringify(value));
const { bolumler, seriler } = JSON.parse(fs.readFileSync(path.join(projectRoot, 'public/otuz-uc-pencere.json'), 'utf8'));
const textOf = ({ metin }) => metin.flatMap(({ m }) => m).map(part => (typeof part === 'string' ? part : part.k || '')).join(' ');

test('otuz-uc-pencere.json: giriş, 33 pencere ve ihtar sırayla, tanımdaki adlarla', () => {
  assert.equal(PENCERELER.length, 33);
  assert.deepEqual(bolumler.map(({ key }) => key), plain(pencere.KEYS));
  assert.deepEqual(bolumler.map(({ ad }) => ad), ['Giriş', ...PENCERELER.map(({ ad }) => ad), 'İhtar']);
  assert.match(textOf(bolumler[34]), /^Şu Otuz Üç Pencereli olan/u);
  bolumler.forEach((chapter, index) => {
    assert.ok(chapter.metin.length > 0 && chapter.kelime > 0, chapter.key);
    assert.ok(chapter.sayfa >= (bolumler[index - 1]?.sayfa || 719) && chapter.sayfa <= 758, chapter.key);
    // Başlıklar metinde yinelenmez, boş paragraf kalmaz.
    assert.doesNotMatch(textOf(chapter), /^[A-ZÇĞİÖŞÜ ]+ PENCERE\b|^İHTAR/u);
    chapter.metin.forEach(({ t, m }) => assert.ok(['p', 'ar', 'h'].includes(t) && m.length && m.every(Boolean), chapter.key));
  });
  assert.match(textOf(bolumler[29]), /^\S.*Bir bahar mevsiminde, garibane, mütefekkirane seyahate gidiyordum\./su);
  // Hâşiyeler metne karışmaz: başta duran başlığa, içteki yerine bağlanır.
  assert.deepEqual(bolumler.filter(({ hasiye }) => hasiye).map(({ key }) => key), ['20', '26']);
  assert.equal(bolumler[3].metin[0].m.filter(part => part.h).length, 1);
  assert.doesNotMatch(textOf(bolumler[3]), /insan efradından ziyadedir/u);
});

test('pencere dersleri: her pencerenin en az bir dersi vardır, videolar tekildir', () => {
  const { items } = seriler['pencere-dersler'];
  assert.deepEqual(items.map(({ videoId }) => videoId), PENCERELER.flatMap(({ dersler }) => dersler.map(({ id }) => id)));
  assert.equal(new Set(items.map(({ videoId }) => videoId)).size, items.length);
  assert.ok(items.every(item => !HARIC_DERSLER[item.videoId] && item.sureSaniye > 0));
  // Dersler pencerenin adını taşır; iki dersli pencerelerde her dersin kendi adı vardır.
  assert.equal(items[0].baslik, 'İhtiyaç');
  assert.deepEqual(items.filter(({ pencere: no }) => no === 31).map(({ baslik }) => baslik), ['Zıddiyet, Ayniyet, Nakış', 'Ruh']);
  assert.equal(new Set(items.map(({ pencere: no }) => no)).size, 33);
  assert.deepEqual(plain(seriProgress.routeOf('pencere-dersler')), { view: 'seri', bolum: 'kainat-kitabi', mod: 'dersler' });
  assert.equal(seriProgress.seriesOfRoute({ bolum: 'kainat-kitabi', mod: 'dersler' }), 'pencere-dersler');
});

test('pencere: adres anahtarı, komşular ve okuma süresi', () => {
  ['0', '1', '33', 'ihtar'].forEach(key => assert.equal(pencere.isChapter(key), true, key));
  ['giris', '34', '01', 'dersler', '', null, undefined].forEach(key => assert.equal(pencere.isChapter(key), false));
  assert.equal(pencere.neighbor('0', -1), null);
  assert.equal(pencere.neighbor('0', 1), '1');
  assert.equal(pencere.neighbor('33', 1), 'ihtar');
  assert.equal(pencere.neighbor('ihtar', 1), null);
  assert.equal(pencere.readingMinutes(56), 1);
  assert.equal(pencere.readingMinutes(1000), 8);
});

test('pencere: kayıt doğrulanır, devam yeri okunmamış pencereyi gösterir', () => {
  const store = read => ({ v: 1, okunan: Object.fromEntries(read.map(no => [no, { at: 5 }])), son: null });
  assert.deepEqual(plain(pencere.normalizeStore(null)), { v: 1, okunan: {}, son: null });
  assert.deepEqual(plain(pencere.normalizeStore({ v: 1, okunan: { 3: { at: 7 }, 99: { at: 1 }, giris: {} }, son: { no: '<x>' } })), { v: 1, okunan: { 3: { at: 7 } }, son: null });
  assert.equal(pencere.resumeKey(store([])), null);
  assert.equal(pencere.resumeKey({ ...store([]), son: { no: '0', at: 1 } }), '0');
  assert.equal(pencere.resumeKey({ ...store(['0']), son: { no: '0', at: 1 } }), '1');
  assert.equal(pencere.resumeKey({ ...store([]), son: { no: '12', at: 1 } }), '12');
  assert.equal(pencere.resumeKey({ ...store(['12', '13']), son: { no: '12', at: 1 } }), '14');
  // Son pencereden sonra baştaki okunmamışa dönülür; hepsi okunduysa devam kartı kalkar.
  assert.equal(pencere.resumeKey({ ...store(['0', '33', 'ihtar']), son: { no: '33', at: 1 } }), '1');
  const all = pencere.KEYS.filter(key => key !== '0' && key !== 'ihtar');
  assert.equal(pencere.resumeKey({ ...store(all), son: { no: '33', at: 1 } }), null);
  const full = { v: 1, okunan: Object.fromEntries(pencere.KEYS.map(no => [no, { at: 1798000000000 }])), son: { no: '33', at: 1798000000000 } };
  assert.ok(JSON.stringify(full).length < ACCOUNT_DATA_LIMITS['tefekkur-pencere'] / 2);
});

test('import-otuz-uc-pencere: sayfa sonunda bölünen cümle birleşir, hâşiye ayrılır, oynatılamayan ders atlanır', () => {
  const pages = [
    { index: 1, blocks: [{ t: 'h', text: 'Otuz Üçüncü Söz' }, { t: 'p', text: 'Giriş metni.' }, { t: 'h', text: 'BİRİNCİ PENCERE' }, { t: 'p', text: 'Not burada. Cümle yarım' }], risaleLayout: { 3: { notes: [{ start: 0, end: 11, text: 'Not burada.' }] } } },
    { index: 2, blocks: [{ t: 'p', text: 'kaldı. Kalın söz.' }, { t: 'ar', text: '۝' }, { t: 'p', text: 'İHTAR Son not.' }], risaleLayout: { 0: { styles: [{ start: 7, end: 12, kind: 'bold' }] } } }
  ];
  assert.deepEqual(buildReading(pages, [{ ad: 'Bir' }]), [
    { key: '0', ad: 'Giriş', sayfa: 1, kelime: 2, metin: [{ t: 'p', m: ['Giriş metni.'] }] },
    { key: '1', ad: 'Bir', sayfa: 1, kelime: 5, hasiye: 'Not burada.', metin: [{ t: 'p', m: ['Cümle yarım kaldı. ', { k: 'Kalın' }, ' söz.'] }] },
    { key: 'ihtar', ad: 'İhtar', sayfa: 2, kelime: 2, metin: [{ t: 'p', m: ['Son not.'] }] }
  ]);
  const video = { status: { embeddable: true, privacyStatus: 'public' }, contentDetails: { duration: 'PT1M' }, snippet: { channelTitle: 'Kanal' } };
  const { built, skipped } = buildLessons([{ ad: 'Bir', dersler: [{ id: 'a', ad: 'Ders' }, { id: 'b' }] }, { ad: 'İki', dersler: [{ id: 'c' }] }], new Map([['a', video], ['c', video]]));
  assert.deepEqual(built.items.map(({ no, pencere: window_, videoId, baslik, etiket }) => [no, window_, videoId, baslik, etiket]), [[1, 1, 'a', 'Ders', '1. Pencere, 1. ders'], [2, 2, 'c', 'İki', '2. Pencere']]);
  assert.deepEqual(skipped, ['1. Pencere, 2. ders (b)']);
});
