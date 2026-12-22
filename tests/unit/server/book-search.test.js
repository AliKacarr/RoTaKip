'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  PAGE_SIZE,
  buildExcerpt,
  buildMatcher,
  createBookSearchService,
  matchRanges,
  searchKey,
  testUnit
} = require('../../../src/server/modules/books/book-search.service');

const BOOKS = [
  { slug: 'kuran-i-kerim', title: "Kur'an-ı Kerim", kind: 'kuran', unit: 'sure', contentVersion: 'k1' },
  { slug: 'mealli-kuran-i-kerim', title: "Mealli Kur'an-ı Kerim", kind: 'kuran', unit: 'sure', contentOf: 'kuran-i-kerim', contentVersion: 'k1' },
  {
    slug: 'sozler', title: 'Sözler', kind: 'risale', unit: 'sayfa', firstPage: 4, lastPage: 6, contentVersion: 's1',
    toc: [{ level: 1, title: 'Birinci Söz', page: 5 }]
  }
];

const SECTIONS = [
  {
    book: 'kuran-i-kerim', index: 1, title: 'Fâtiha',
    ayat: [{ n: 1, ar: 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ', meal: 'Rahmân ve rahîm olan Allah’ın adıyla.' }]
  },
  { book: 'sozler', index: 4, blocks: [{ t: 'h', text: 'Sözler' }] },
  {
    book: 'sozler', index: 5,
    blocks: [
      { t: 'p', text: 'İman hakikatleri Kur’ân’ın nurudur.' },
      { t: 'p', text: 'Şükür, nimetin anahtarıdır; hakikî iman ise saadettir.' }
    ]
  }
];

function createService(books = BOOKS, sections = SECTIONS) {
  const calls = { sections: 0, slugs: [] };
  const bookService = {
    listBooks: async () => books.map(({ toc: _toc, ...book }) => book),
    getBook: async slug => books.find(book => book.slug === slug) || null
  };
  const getCollection = async () => ({
    find(filter) {
      calls.sections += 1;
      calls.slugs.push(filter.book.$in);
      return { toArray: async () => sections.filter(section => filter.book.$in.includes(section.book)) };
    }
  });
  return { calls, service: createBookSearchService({ getCollection, bookService }) };
}

test('kitap araması: tire ve eğik çizgi içeren sorgu geçerli düzenek üretir', () => {
  for (const query of ['Kur\'an-ı Kerim', 'kitab/ı', 'a-b-c']) {
    const matcher = buildMatcher(query);
    assert.equal(matcher.error, undefined, query);
    assert.ok(matcher.regexes.length > 0, query);
  }
  assert.equal(testUnit(buildMatcher('Kur\'an-ı'), 'Kuran-ı Kerim’in'), true);
});

test('kitap araması: tırnak, şapka ve benzer harf ayarları sorguyu genişletir', () => {
  const unit = 'Kur’ân’ın nurudur, şükür ve hakikî iman.';
  assert.equal(testUnit(buildMatcher('kuran'), unit), true);
  assert.equal(testUnit(buildMatcher('kuran', { quotes: '0' }), unit), false);
  assert.equal(testUnit(buildMatcher('hakiki'), unit), true);
  assert.equal(testUnit(buildMatcher('hakiki', { hats: '0' }), unit), false);
  assert.equal(testUnit(buildMatcher('sukur'), unit), true);
  assert.equal(testUnit(buildMatcher('sukur', { similar: '0' }), unit), false);
  // Büyük/küçük harf Türkçe kurala göre: İ ↔ i, I ↔ ı.
  assert.equal(testUnit(buildMatcher('iman', { similar: '0' }), 'İMAN'), true);
  assert.equal(testUnit(buildMatcher('ışık', { similar: '0' }), 'IŞIK'), true);
  // Kelime başında eşleşir: ek alabilir, kelimenin ortasında aranmaz.
  assert.equal(testUnit(buildMatcher('iman'), 'imanın nuru'), true);
  assert.equal(testUnit(buildMatcher('man'), 'imanın nuru'), false);
  assert.deepEqual(buildMatcher('a'), { error: 'short' });
  assert.deepEqual(buildMatcher('x'.repeat(101)), { error: 'long' });
});

test('kitap araması: anahtar ön elemesi hiçbir ayarda sonucu değiştirmez', () => {
  const texts = [
    'Kur’ân’ın nurudur, şükür ve hakikî iman.', 'KURAN-I KERİM', 'İnsanın ıslahı', 'IŞIK ışık isik',
    'ḥaḳīḳat', 'Hâşiye: ateş ve âteş', 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ', 'إِنَّ ٱلْإِنسَٰنَ', 'a-b-c 1/2', 'k\u0302ur\u0302an'
  ];
  const queries = ['kuran', "Kur'an-ı", 'şükür', 'sukur', 'hakiki', 'ışık', 'İSİK', 'ateş', 'الله', 'الانسان', 'a-b', '1/2', 'iman nur', 'kûran'];
  const variants = [{}, { quotes: '0' }, { hats: '0' }, { similar: '0' }, { quotes: '0', hats: '0', similar: '0' }];
  for (const mode of ['all', 'exact', 'any']) {
    for (const extra of variants) {
      for (const query of queries) {
        const matcher = buildMatcher(query, { mode, ...extra });
        if (matcher.error) continue;
        for (const text of texts) {
          assert.equal(testUnit(matcher, text, searchKey(text)), testUnit(matcher, text), `${mode} ${JSON.stringify(extra)} ${query} / ${text}`);
        }
      }
    }
  }
  // Anahtar: küçük harf, işaretsiz, tırnaksız; Arapçada harekesiz ve elif biçimleri bir.
  assert.equal(searchKey('Kur’ân-ı ŞÜKÜR'), 'kuran-i sukur');
  assert.equal(searchKey('ٱللَّهِ'), 'الله');
});

test('kitap araması: tümü, aynen ve herhangi biri kipleri', () => {
  const text = 'hakikat ve iman beraberdir';
  assert.equal(testUnit(buildMatcher('iman hakikat'), text), true);
  assert.equal(testUnit(buildMatcher('iman hakikat', { mode: 'exact' }), text), false);
  assert.equal(testUnit(buildMatcher('ve iman', { mode: 'exact' }), text), true);
  assert.equal(testUnit(buildMatcher('iman nur'), text), false);
  assert.equal(testUnit(buildMatcher('iman nur', { mode: 'any' }), text), true);
  // Arapçada harekeler ve elif biçimleri gözetilmez.
  assert.equal(testUnit(buildMatcher('الرحمن'), 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ'), true);
});

test('kitap araması: alıntı ilk eşleşmenin çevresinden alınır, işaretler alıntıdaki yeri gösterir', () => {
  const text = `${'önce '.repeat(30)}iman   hakikati ${'sonra '.repeat(50)}`;
  const matcher = buildMatcher('iman hakikat');
  const { excerpt, highlights } = buildExcerpt(text, matchRanges(matcher, text));
  assert.ok(excerpt.startsWith('…') && excerpt.endsWith('…'));
  assert.deepEqual(highlights.map(([from, to]) => excerpt.slice(from, to)), ['iman', 'hakikat']);
});

test('kitap araması: sonuçlar kitap sırasıyla, konum ve bölüm adıyla döner; içerik bir kez okunur', async () => {
  const { calls, service } = createService();
  service.warm();
  const result = await service.search({ q: 'iman' });
  assert.equal(result.total, 2);
  assert.deepEqual(result.counts, { sozler: 2 });
  assert.deepEqual(result.hits.map(hit => [hit.slug, hit.position, hit.location]), [
    ['sozler', { page: 5, step: 1 }, 'Sayfa 5 · Birinci Söz'],
    ['sozler', { page: 5, step: 2 }, 'Sayfa 5 · Birinci Söz']
  ]);
  assert.equal(result.next, null);
  // Sonuç kartında solda bölüm adı, sağda sayfa durur.
  assert.deepEqual(result.hits.map(hit => [hit.heading, hit.spot]), [['Birinci Söz', 's. 5'], ['Birinci Söz', 's. 5']]);
  assert.equal(result.hits[0].paragraph, undefined);
  // `limit=0` yalnız sayıları, `full=1` önizleme için paragrafın tamamını getirir.
  const countsOnly = await service.search({ q: 'iman', limit: '0' });
  assert.deepEqual([countsOnly.total, countsOnly.hits.length, countsOnly.next], [2, 0, null]);
  const paged = await service.search({ q: 'iman', limit: '1', full: '1' });
  assert.equal(paged.next, 1);
  assert.equal(paged.hits[0].paragraph.excerpt, 'İman hakikatleri Kur’ân’ın nurudur.');
  assert.deepEqual(paged.hits[0].paragraph.highlights, [[0, 4]]);

  const quran = await service.search({ q: 'rahman', books: 'kuran-i-kerim' });
  assert.deepEqual(quran.hits.map(hit => [hit.position, hit.location, hit.heading, hit.spot]), [[{ sure: 1, ayet: 1 }, 'Fâtiha · 1. ayet · Meal', 'Fâtiha', '1. ayet · Meal']]);
  const arabic = await service.search({ q: 'الرحيم' });
  assert.equal(arabic.hits[0].arabic, true);
  // Mealli Kur'an aynı metni taşıdığından ayrıca aranmaz.
  assert.equal((await service.search({ q: 'rahman', books: 'mealli-kuran-i-kerim' })).total, 0);
  assert.equal(calls.sections, 1);
  assert.deepEqual(await service.search({ q: ' ' }), { error: 'short' });
  assert.equal(PAGE_SIZE, 30);
});

test('kitap araması: sürümü değişen kitap tek başına yeniden okunur, bu sırada eski dizinle aranır', async () => {
  const books = BOOKS.map(book => ({ ...book }));
  const sections = SECTIONS.map(section => ({ ...section }));
  const { calls, service } = createService(books, sections);
  assert.equal((await service.search({ q: 'saadet' })).total, 1);
  assert.equal(calls.sections, 1);

  books.find(book => book.slug === 'sozler').contentVersion = 's2';
  sections[2] = { ...sections[2], blocks: [{ t: 'p', text: 'Yeni metin: saadet ve saadet.' }, { t: 'p', text: 'Saadet' }] };
  // Yenileme arka planda sürerken yanıt eski dizinden gelir.
  assert.equal((await service.search({ q: 'saadet' })).total, 1);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await service.search({ q: 'saadet' })).total, 2);
  assert.deepEqual(calls.slugs.at(-1), ['sozler']);
  assert.equal(calls.sections, 2);
});
