'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildDocument,
  categoryKey,
  decodeHtml,
  parentPages,
  parseListPage,
  parseVideoPage,
  withParents
} = require('../../../scripts/import-nur-penceresi');
const {
  NUR_VIDEO_COLLECTION,
  createNurPenceresiService,
  isNurCategoryKey,
  lessonOf
} = require('../../../src/server/modules/inspiration/nur-penceresi.service');
const { parseLecturerPhotos } = require('../../../scripts/import-nur-hoca-resimleri');
const { KONU_GRUPLARI } = require('../../../src/server/modules/inspiration/nur-penceresi-kategorileri');

const CATEGORIES = [
  { _id: 'kitap.sozler', ad: 'SÖZLER' },
  { _id: 'kitap.sozler.birinci-soz', ad: 'Birinci Söz', sira: 1 },
  { _id: 'kitap.sozler.ikinci-soz', ad: 'İkinci Söz', sira: 2 },
  { _id: 'kitap.sozler.otuzuncu-soz', ad: 'Otuzuncu Söz', sira: 30 },
  { _id: 'kitap.mektubat', ad: 'MEKTUBAT' },
  { _id: 'konu.sabir', ad: 'Sabır' },
  { _id: 'konu.yeni-konu', ad: 'Yeni Konu' },
  { _id: 'hoca.halil-dulgar', ad: 'Halil Dülgar' },
  { _id: 'hoca.burhan-sabaz-dr', ad: 'Burhan Sabaz (Dr.)' },
  { _id: 'hoca.burhan-sabaz-dr.30-soz-dersleri', ad: '30.Söz Dersleri' },
  { _id: 'bizden.soru-cevap', ad: 'Soru - Cevap' },
  { _id: 'bizden.soru-cevap.sorularla-mektubat', ad: 'Sorularla Mektubat', sira: 2 },
  { _id: 'bizden.soru-cevap.sorularla-sozler', ad: 'Sorularla Sözler', sira: 1 },
  { _id: 'bizden.soru-cevap.sorularla-sozler.birinci-soz', ad: 'Birinci Söz', sira: 1 },
  { _id: 'bizden.soru-cevap.sorularla-sozler.ikinci-soz', ad: 'İkinci Söz', sira: 2 }
];

const video = (videoId, baslik, tarih, kategoriler) => ({ videoId, baslik, tarih: new Date(tarih), sureSaniye: 600, kategoriler });
const VIDEOS = [
  video('ders2', '30.Söz, 1.Maksat, 2.Ders', '2026-12-20', ['hoca.burhan-sabaz-dr', 'kitap.sozler', 'kitap.sozler.otuzuncu-soz']),
  video('sabir', 'Sabırsız nefsi susturan hakikat', '2026-12-10', ['hoca.halil-dulgar', 'konu.sabir', 'kitap.mektubat']),
  video('ders1', '30.Söz, 1.Maksat, 1.Ders', '2026-12-01', ['hoca.burhan-sabaz-dr', 'hoca.burhan-sabaz-dr.30-soz-dersleri', 'kitap.sozler', 'kitap.sozler.otuzuncu-soz']),
  video('besmele', 'Bismillah her hayrın başıdır', '2026-12-15', ['hoca.halil-dulgar', 'konu.yeni-konu', 'kitap.sozler', 'kitap.sozler.birinci-soz', 'konu.adsiz'])
];

function setup(videos = VIDEOS) {
  const context = { now: 0, reads: 0, down: false };
  context.service = createNurPenceresiService({
    now: () => context.now,
    cacheTtlMs: 1000,
    listLecturerPhotos: async () => ['halil-dulgar.webp'],
    getCollection: async name => {
      if (context.down) throw new Error('DB not ready');
      const isVideos = name === NUR_VIDEO_COLLECTION;
      if (isVideos) context.reads += 1;
      return { find: () => ({ toArray: async () => structuredClone(isVideos ? videos : CATEGORIES) }) };
    }
  });
  return context;
}

const ids = result => result.items.map(({ videoId }) => videoId);

test('site yolu kategori anahtarına çevrilir', () => {
  assert.equal(categoryKey('/risale-i-nura-gore/sozler/birinci-soz'), 'kitap.sozler.birinci-soz');
  assert.equal(categoryKey('/konulara-gore/konulara-gore/namaz'), 'konu.namaz');
  assert.equal(categoryKey('/goruntulu-ve-sesli-dersler/sahislara-gore/halil-dulgar?page=2'), 'hoca.halil-dulgar');
  assert.equal(categoryKey('/goruntulu-ve-sesli-dersler/bizden-videolar/kisa-kisa'), 'bizden.kisa-kisa');
  ['/risale-i-nura-gore', '/video/x', '/risale-i-nura-gore/<script>', ''].forEach(path => assert.equal(categoryKey(path), ''));
  assert.deepEqual(withParents('kitap.sozler.birinci-soz'), ['kitap.sozler', 'kitap.sozler.birinci-soz']);
  assert.equal(decodeHtml('Kur&#039;an &amp; <b>S&uuml;nnet</b> &#x2013; 1'), 'Kur\'an & S&uuml;nnet – 1');
});

test('kategori sayfasından videolar, alt kategoriler ve son sayfa okunur', () => {
  const html = `
    <h2><a href="/risale-i-nura-gore/sozler/birinci-soz"><img src="x"></a></h2>
    <h2><a href="/risale-i-nura-gore/sozler/birinci-soz">Birinci Söz</a></h2><h2><a href="/risale-i-nura-gore/sozler/ikinci-soz">İkinci Söz</a></h2>
    <h3 class="field-content"><a href="/video/a-1">A</a></h3><h3 class="field-content"><a href="/video/b-2">B</a></h3>
    <a href="/risale-i-nura-gore/sozler?page=1">2</a><a href="/risale-i-nura-gore/sozler?page=15">16</a>`;
  assert.deepEqual(parseListPage(html, 'risale-i-nura-gore/sozler'), {
    slugs: ['a-1', 'b-2'],
    subcategories: [
      { anahtar: 'kitap.sozler.birinci-soz', ad: 'Birinci Söz', yol: 'risale-i-nura-gore/sozler/birinci-soz' },
      { anahtar: 'kitap.sozler.ikinci-soz', ad: 'İkinci Söz', yol: 'risale-i-nura-gore/sozler/ikinci-soz' }
    ],
    lastPage: 15
  });
});

test('hoca sayfasından resimler okunur', () => {
  const root = '/goruntulu-ve-sesli-dersler/sahislara-gore';
  const files = 'https://sorularlarisale.com/sites/default/files/kateogori_resimleri';
  assert.deepEqual(parseLecturerPhotos(`
    <a href="${root}/halil-dulgar"><img class="x" src="${files}/halil-dulgar.jpg" alt="" /></a><a href="${root}/halil-dulgar">Halil Dülgar</a>
    <a href="${root}/umit-beyis"><img src="/loading.png" data-src="${files}/umit-beyis.png?itok=1"></a>
    <a href="${root}/kotu"><img src="https://baska.site/sites/default/files/x.jpg"></a><a href="/video/x"><img src="${files}/x.jpg"></a>`), [
    { slug: 'halil-dulgar', resim: 'sites/default/files/kateogori_resimleri/halil-dulgar.jpg' },
    { slug: 'umit-beyis', resim: 'sites/default/files/kateogori_resimleri/umit-beyis.png' }
  ]);
});

test('derin başlığın üst sayfaları en üstten başlayarak bulunur', () => {
  const bizden = 'goruntulu-ve-sesli-dersler/bizden-videolar';
  assert.deepEqual(parentPages({ anahtar: 'bizden.soru-cevap.sorularla-sozler.birinci-soz', yol: `${bizden}/soru-cevap/sorularla-sozler/birinci-soz` }), [
    { anahtar: 'bizden.soru-cevap', yol: `${bizden}/soru-cevap` },
    { anahtar: 'bizden.soru-cevap.sorularla-sozler', yol: `${bizden}/soru-cevap/sorularla-sozler` }
  ]);
  assert.deepEqual(parentPages({ anahtar: 'konu.namaz', yol: 'konulara-gore/konulara-gore/namaz' }), []);
});

test('video sayfasından yalnız videonun kendi kategorileri alınır, oynatılamayan video işaretlenir', () => {
  const html = `<a href="/risale-i-nura-gore/mektubat">Mektubat</a><article id="x"><h1 class="ui header">Sabır &amp; şükür</h1>
    <div class='date'>Tarih: 21.12.2026 - 11:28 | Güncelleme</div><iframe src="//www.youtube.com/embed/kPnF5FQ_8IA?rel=0"></iframe>
    <p><a href="/konulara-gore/namaz">Namaz</a></p><b>Kategorileri:</b> <a href="/konulara-gore/sabir">Sabır</a>,
    <a href="/risale-i-nura-gore/sozler/birinci-soz">Birinci Söz</a></article><a href="/konulara-gore/dunya">Dünya</a>`;
  const page = parseVideoPage(html);
  assert.equal(page.baslik, 'Sabır & şükür');
  assert.equal(page.videoId, 'kPnF5FQ_8IA');
  assert.equal(page.tarih.toISOString(), '2026-12-21T08:28:00.000Z');
  const status = { embeddable: true, privacyStatus: 'public' };
  const document = buildDocument('x', page, { status, contentDetails: { duration: 'PT10M' } });
  assert.deepEqual(document.kategoriler, ['konu.sabir', 'kitap.sozler', 'kitap.sozler.birinci-soz']);
  assert.equal(document.aktif, true);
  assert.equal(document.sureSaniye, 600);
  assert.equal(buildDocument('x', page, { status: { ...status, embeddable: false }, contentDetails: { duration: 'PT10M' } }).neden, 'gömmeye kapalı');
  assert.equal(buildDocument('x', page, null).aktif, false);
  assert.equal(buildDocument('x', parseVideoPage(''), null).neden, 'başlık yok');
  const drive = buildDocument('x', parseVideoPage('<article><h1>Tahrip</h1><iframe src="https://drive.google.com/file/d/1Y0F-dz_M/preview"></iframe></article>'), null);
  assert.deepEqual([drive.aktif, drive.neden, drive.driveId], [false, 'Google Drive videosu', '1Y0F-dz_M']);
});

test('kategoriler sayılarıyla ve düzenli gelir', async () => {
  const overview = await setup().service.getNurOverview();
  assert.equal(overview.toplam, 4);
  assert.deepEqual(overview.kitaplar.map(({ anahtar, ad, sayi }) => [anahtar, ad, sayi]), [['kitap.sozler', 'Sözler', 3], ['kitap.mektubat', 'Mektubat', 1]]);
  // Gruplanmamış konu "Diğer konular"a düşer; adı bilinmeyen kategori gösterilmez.
  assert.deepEqual(overview.konular.map(group => [group.ad, group.konular.map(({ ad }) => ad)]), [
    ['Ahlak ve nefis terbiyesi', ['Sabır']],
    ['Diğer konular', ['Yeni Konu']]
  ]);
  assert.deepEqual(overview.hocalar.map(({ ad }) => ad), ['Dr. Burhan Sabaz', 'Halil Dülgar']);
  // Resmi olmayan hocada alan hiç gelmez.
  assert.deepEqual(overview.hocalar.map(({ resim }) => resim), [undefined, '/images/nur-hocalar/halil-dulgar.webp']);
  assert.deepEqual(overview.bizden, []);
});

test('numaralı dersler bir arada ve sırayla, ötekiler en yeni üstte durur', async () => {
  const result = await setup().service.listNurVideos({ kategori: 'kitap.sozler' });
  assert.deepEqual(ids(result), ['ders1', 'ders2', 'besmele']);
  assert.equal(result.ad, 'Sözler');
  assert.deepEqual(result.altlar.map(({ ad }) => ad), ['Birinci Söz', 'Otuzuncu Söz']);
  assert.deepEqual(result.items[0].etiketler.map(({ ad }) => ad), ['Sözler · Otuzuncu Söz', 'Dr. Burhan Sabaz · 30.Söz Dersleri']);
  assert.equal(result.items[0].hoca, 'Dr. Burhan Sabaz');
  assert.deepEqual(lessonOf('İşaratü\'l-İ\'caz 64. Ders, Semanın Ayetleri'), { seri: 'isaratul icaz', no: 64 });
  assert.equal(lessonOf('Derslerin en güzeli'), null);
});

test('dört kademeli kategori: alt başlıklar, en altta kardeşler, üstlerin yolu', async () => {
  const keys = key => withParents(key);
  const { service } = setup([
    video('a', 'Bir', '2026-12-03', [...keys('bizden.soru-cevap.sorularla-sozler.birinci-soz'), 'hoca.halil-dulgar']),
    video('b', 'İki', '2026-12-02', keys('bizden.soru-cevap.sorularla-sozler.ikinci-soz')),
    video('c', 'Üç', '2026-12-01', keys('bizden.soru-cevap.sorularla-mektubat'))
  ]);
  const top = await service.listNurVideos({ kategori: 'bizden.soru-cevap' });
  assert.deepEqual(top.altlar.map(({ ad, sayi }) => [ad, sayi]), [['Sorularla Sözler', 2], ['Sorularla Mektubat', 1]]);
  assert.deepEqual(top.yol, []);
  assert.deepEqual(top.items[0].etiketler.map(({ ad }) => ad), ['Halil Dülgar', 'Sorularla Sözler · Birinci Söz']);
  const middle = await service.listNurVideos({ kategori: 'bizden.soru-cevap.sorularla-sozler' });
  assert.deepEqual(ids(middle), ['a', 'b']);
  assert.deepEqual(middle.altlar.map(({ ad }) => ad), ['Birinci Söz', 'İkinci Söz']);
  const leaf = await service.listNurVideos({ kategori: 'bizden.soru-cevap.sorularla-sozler.ikinci-soz' });
  assert.equal(leaf.ad, 'İkinci Söz');
  assert.deepEqual(leaf.yol.map(({ ad }) => ad), ['Soru - Cevap', 'Sorularla Sözler']);
  assert.deepEqual(leaf.altlar.map(({ ad }) => ad), ['Birinci Söz', 'İkinci Söz']);
  // Süzgeç seçiliyken videosu kalmayan başlık gizlenir, açık olan listede kalır.
  const filtered = await service.listNurVideos({ kategori: 'bizden.soru-cevap', suz: 'hoca.halil-dulgar' });
  assert.deepEqual(filtered.altlar.map(({ ad, sayi }) => [ad, sayi]), [['Sorularla Sözler', 1]]);
  const empty = await service.listNurVideos({ kategori: 'bizden.soru-cevap.sorularla-sozler.ikinci-soz', suz: 'hoca.halil-dulgar' });
  assert.deepEqual(empty.altlar.map(({ sayi }) => sayi), [1, 0]);
});

test('süzgeç ve arama', async () => {
  const { service } = setup();
  const filtered = await service.listNurVideos({ kategori: 'kitap.sozler', suz: 'hoca.halil-dulgar' });
  assert.deepEqual(ids(filtered), ['besmele']);
  // Seçenekler süzülmemiş listeden gelir ki başka hocaya geçilebilsin.
  assert.deepEqual(filtered.suzgecler.map(({ anahtar, sayi }) => [anahtar, sayi]), [['hoca.burhan-sabaz-dr', 2], ['hoca.halil-dulgar', 1]]);
  assert.deepEqual((await service.listNurVideos({ kategori: 'hoca.halil-dulgar' })).suzgecler.map(({ anahtar }) => anahtar), ['kitap.sozler', 'kitap.mektubat']);
  assert.deepEqual(ids(await service.listNurVideos({ ara: 'SABIR' })), ['sabir']);
  assert.deepEqual(ids(await service.listNurVideos({ ara: 'dülgar birinci söz' })), ['besmele']);
  assert.deepEqual(ids(await service.listNurVideos({ ara: 'bulunmaz' })), []);
  for (const invalid of [{}, { ara: 'a' }, { kategori: 'kitap' }, { kategori: '$where' }, { kategori: 'konu.sabir', suz: '../x' }]) {
    assert.equal(await service.listNurVideos(invalid), null);
  }
  assert.ok(isNurCategoryKey('kitap.sozler.birinci-soz'));
});

test('sayfalama: istenen videoya kadar uzar, aynı video bir kez gösterilir', async () => {
  const many = Array.from({ length: 100 }, (_, index) => video(`v${index}`, `Video ${index}`, Date.UTC(2026, 0, 200 - index), ['konu.sabir']));
  const { service } = setup([...many, video('v5', 'Video 5 (yeniden)', '2020-01-01', ['kitap.mektubat'])]);
  const first = await service.listNurVideos({ kategori: 'konu.sabir' });
  assert.equal(first.items.length, 30);
  assert.equal(first.toplam, 100);
  assert.equal(first.sonraki, 30);
  const last = await service.listNurVideos({ kategori: 'konu.sabir', offset: '90' });
  assert.equal(last.items.length, 10);
  assert.equal(last.sonraki, null);
  const reached = await service.listNurVideos({ kategori: 'konu.sabir', video: 'v65' });
  assert.equal(reached.items.length, 90);
  assert.equal(reached.sonraki, 90);
  assert.deepEqual(ids(await service.listNurVideos({ kategori: 'kitap.mektubat' })), ['v5']);
});

test('katalog bellekte tutulur, hata önbelleğe alınmaz', async () => {
  const context = setup();
  context.down = true;
  await assert.rejects(context.service.getNurOverview());
  context.down = false;
  await context.service.getNurOverview();
  await context.service.listNurVideos({ kategori: 'konu.sabir' });
  assert.equal(context.reads, 1);
  context.now = 2000;
  await context.service.getNurOverview();
  assert.equal(context.reads, 2);
});

test('konular birden çok başlıkta yer almaz', () => {
  const slugs = KONU_GRUPLARI.flatMap(({ konular }) => konular);
  assert.equal(new Set(slugs).size, slugs.length);
});
