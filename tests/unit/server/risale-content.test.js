'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildRisaleToc,
  expandSectionTitle,
  segmentPage,
  turkishOrdinal
} = require('../../../src/server/modules/books/risale-content');

const LONG_ARABIC = 'بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّحٖيمِ وَ بِهٖ نَسْتَعٖينُ';

test('sıra sayıları Türkçe yazılır', () => {
  assert.equal(turkishOrdinal(1), 'Birinci');
  assert.equal(turkishOrdinal(10), 'Onuncu');
  assert.equal(turkishOrdinal(14), 'On Dördüncü');
  assert.equal(turkishOrdinal(33), 'Otuz Üçüncü');
  assert.equal(turkishOrdinal(40), 'Kırkıncı');
});

test('RNK bölüm kısaltmaları açılır', () => {
  assert.equal(expandSectionTitle('1.Söz'), 'Birinci Söz');
  assert.equal(expandSectionTitle("14.Lem'anın 2.Makamı"), "On Dördüncü Lem'anın İkinci Makamı");
  assert.equal(expandSectionTitle('11-12.Hakikat'), '11–12. Hakikat');
  assert.equal(expandSectionTitle('Bediüzzaman ve R.Nur'), 'Bediüzzaman ve Risale-i Nur');
  assert.equal(expandSectionTitle('Lemaat'), 'Lemaat');
});

test('sayfa: uzun Arapça ayrı blok, büyük harfli dizi başlık, Türkçe paragraf', () => {
  assert.deepEqual(segmentPage(`${LONG_ARABIC} Ey kardeş! BİRİNCİ NÜKTE İnsan muhtaçtır.`), [
    { t: 'ar', text: LONG_ARABIC },
    { t: 'p', text: 'Ey kardeş!' },
    { t: 'h', text: 'BİRİNCİ NÜKTE' },
    { t: 'p', text: 'İnsan muhtaçtır.' }
  ]);
});

test('sayfa: Türkçeden sonraki " , " paragraf sonu, Arapçadan sonraki virgül ek birleştiricisi', () => {
  assert.deepEqual(segmentPage('Said Nursî , Aziz kardeşlerim! تَشَكَّلَ بِنَفْسِهٖ , dir. وَ اعْتَصِمُوا ,emriyle'), [
    { t: 'p', text: 'Said Nursî' },
    { t: 'p', text: 'Aziz kardeşlerim! تَشَكَّلَ بِنَفْسِهٖ dir. وَ اعْتَصِمُوا emriyle' }
  ]);
});

test('sayfa: tek büyük harfli kelime (ör. "ALLAH") başlık sayılmaz, boş sayfa blok vermez', () => {
  assert.deepEqual(segmentPage('Her şey ALLAH içindir.'), [{ t: 'p', text: 'Her şey ALLAH içindir.' }]);
  assert.deepEqual(segmentPage(' , '), []);
});

test('içindekiler: bölüm başı en küçük sayfa, alt bölümler en çok adlandıran okuyucudan', () => {
  const clips = [
    { reader_name: 'A', section_no: 1, section: '1.Söz', page_first: 4, page_last: 8 },
    { reader_name: 'A', section_no: 2, section: '10.Söz', subsection: '1', description: null, page_first: 53, page_last: 55 },
    { reader_name: 'A', section_no: 2, section: '10.Söz', subsection: '2', description: '1-6.Suret', page_first: 55, page_last: 58 },
    { reader_name: 'A', section_no: 2, section: '10.Söz', subsection: '15', description: '1.Zeyl - 1', page_first: 102, page_last: 109 },
    { reader_name: 'A', section_no: 2, section: '10.Söz', subsection: '16', description: '1.Zeyl - 2', page_first: 109, page_last: 113 },
    { reader_name: 'B', section_no: 2, section: '10.Söz', subsection: 'Hatime', page_first: 52, page_last: 120 }
  ];
  assert.deepEqual(buildRisaleToc(clips, { firstPage: 4, lastPage: 862 }), [
    { level: 1, title: 'Birinci Söz', page: 4 },
    { level: 1, title: 'Onuncu Söz', page: 52 },
    { level: 2, title: '1–6. Suret', page: 55 },
    { level: 2, title: 'Birinci Zeyl', page: 102 }
  ]);
});

test('içindekiler: tek bölümlü kitapta (Lâhika) boştur, sayfalar kitabın aralığına çekilir', () => {
  assert.deepEqual(buildRisaleToc([{ reader_name: 'A', section_no: 1, section: 'Barla', page_first: 1 }]), []);
  const toc = buildRisaleToc([
    { reader_name: 'A', section_no: 1, section: 'Giriş', page_first: 1 },
    { reader_name: 'A', section_no: 2, section: '1.Makale', page_first: 11 }
  ], { firstPage: 5, lastPage: 143 });
  assert.deepEqual(toc.map(item => item.page), [5, 11]);
});

test('içindekiler: başlık metinde aranır, bulunan sayfaya bağlanır, paragraf başlığı ayrılır', () => {
  const { anchorTocHeadings } = require('../../../src/server/modules/books/risale-content');
  const toc = [
    { level: 1, title: 'Birinci Söz', page: 4 },
    { level: 1, title: 'İkinci Söz', page: 7 },
    { level: 2, title: '1–6. Suret', page: 8 }
  ];
  const blocksByPage = new Map([
    [4, [{ t: 'p', text: 'Sözler' }]],
    [6, [{ t: 'p', text: 'Birinci Söz Bismillah her hayrın başıdır.' }]],
    [7, [{ t: 'p', text: "İKİNCİ SÖZ'" }, { t: 'p', text: 'Metin' }]],
    [8, [{ t: 'p', text: 'Suret yok' }]]
  ]);
  assert.equal(anchorTocHeadings(toc, blocksByPage), 2);
  assert.deepEqual(toc, [
    { level: 1, title: 'Birinci Söz', page: 6, block: 0 },
    { level: 1, title: 'İkinci Söz', page: 7, block: 0 },
    { level: 2, title: '1–6. Suret', page: 8 }
  ]);
  assert.deepEqual(blocksByPage.get(6), [
    { t: 'h', text: 'Birinci Söz' },
    { t: 'p', text: 'Bismillah her hayrın başıdır.' }
  ]);
  assert.equal(blocksByPage.get(7)[0].t, 'h');
});

test('sayfa: "(Resim)" ve ardından gelen açıklama tek fotoğraf bloğu olur', () => {
  assert.deepEqual(segmentPage(",(Resim) ,(Üstad Barla'da çekilmiş resmi)"), [
    { t: 'resim', text: "Üstad Barla'da çekilmiş resmi" }
  ]);
  assert.deepEqual(segmentPage(',(Resim) , Üstad Barla\'da'), [{ t: 'resim', text: "Üstad Barla'da" }]);
});
