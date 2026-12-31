'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  assemble, ayahBlocks, buildCelcelutiye, buildHizbulKuran, buildKenzulArs, cleanArabic, mealEdition, parseWiki
} = require('../../../scripts/evrad-content');

test('Arapça temizliği yalnız harekeyi doğru harfe taşır, süsleri tekleştirir', () => {
  assert.equal(cleanArabic('# لاَ اِلىَ'), 'لَا اِلَى'.normalize('NFKC'));
  assert.equal(cleanArabic('يَا اَللّٰهُ * يَا رَحْمٰنُ *'), 'يَا اَللّٰهُ ❁ يَا رَحْمٰنُ'.normalize('NFKC'));
});

test('vikimetin başlıklara, Arapçaya ve meale ayrılır; site satırları atılır', () => {
  const groups = parseWiki([
    '= Sayfa =', '== Birinci Bâb ==', '{{Arabi|يَا اَللّٰهُ}}', '1. Ey Allah!', '----', "''Editör notu''", '[[Kategori:Dua]]'
  ].join('\n'));
  assert.deepEqual(groups, [{
    title: 'Birinci Bâb',
    blocks: [{ t: 'ar', text: cleanArabic('يَا اَللّٰهُ') }, { t: 'meal', text: '1. Ey Allah!' }]
  }]);
});

test('ayet bloğu numarasını ve secde işaretini taşır, ortak meal bir kez yazılır', () => {
  const section = { index: 7, ayat: [
    { n: 1, ar: 'ا', meal: 'Ortak', mealTo: 2 }, { n: 2, ar: 'ب', mealFrom: 1 }, { n: 3, ar: 'ت', meal: 'Son', secde: true }
  ] };
  assert.deepEqual(ayahBlocks(section, [1, 2, 3]), [
    { t: 'ar', ayet: 1, text: 'ا ﴿١﴾' }, { t: 'meal', text: '1-2 - Ortak' },
    { t: 'ar', ayet: 2, text: 'ب ﴿٢﴾' },
    { t: 'ar', ayet: 3, text: 'ت ﴿٣﴾ ۩' }, { t: 'meal', text: '3 - Son' }
  ]);
  assert.throws(() => ayahBlocks(section, [4]), /Ayet bulunamadı/);
});

test('mealli baskı aynı metni paylaşır, mealle açılır ve asıl kitabın ardında durur', () => {
  const base = assemble({ slug: 'hizbul-hakaik', title: "Hizbü'l-Hakaik", order: 1, hasMeal: true }, [
    { toc: [{ level: 1, title: 'Dualar', heading: true }], blocks: [{ t: 'ar', text: 'ا' }] }
  ]);
  assert.deepEqual(base.sections, [{ index: 1, blocks: [{ t: 'h', text: 'Dualar', part: true }, { t: 'ar', text: 'ا' }] }]);
  assert.deepEqual(base.book.toc, [{ level: 1, title: 'Dualar', page: 1 }]);
  const meal = mealEdition(base);
  assert.equal(meal.slug, 'mealli-hizbul-hakaik');
  assert.equal(meal.contentOf, 'hizbul-hakaik');
  assert.equal(meal.defaultView, 'meal');
  assert.equal(meal.order, 2);
  assert.equal(meal.hasMeal, true);
  assert.equal(meal.contentVersion, base.book.contentVersion);
  assert.equal('toc' in meal, false);
});

test('eksik ya da değişmiş kaynak aktarımı durdurur', () => {
  assert.throws(() => buildCelcelutiye('== 1 ==\nيَا اَللّٰهُ', []));
  assert.throws(() => buildKenzulArs('<p>يَا اَللّٰهُ</p>', []));
  assert.throws(() => buildHizbulKuran('', [], []), /114 sure/);
});
