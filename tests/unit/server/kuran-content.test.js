'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  checkMealCoverage,
  createLocator,
  parseMealPage,
  parseMealPages,
  parseTanzilMetadata,
  parseTanzilText
} = require('../../../src/server/modules/books/kuran-content');

function mealPage({ sura = 26, notes, previous = '', next = '', body }) {
  return [
    '{{Eser başlığı',
    '|başlık = [[Kur\'an]]',
    `|önceki = ${previous}`,
    `|sonraki = ${next}`,
    `|notlar = ${notes ?? `Toplam ayet sayısı, 5'tir. Mushaf sırası, ${sura}'dir.`}`,
    '}}',
    '{{Ortalı ve hizalı|',
    body,
    '}}'
  ].join('\n');
}

test('meal: her işaret bir ayet, sure numarası nottan okunur', () => {
  const { sura, entries } = parseMealPage(mealPage({ body: '{{kısım||1}}Bir\n{{kısım||2}}İki' }));
  assert.equal(sura, 26);
  assert.deepEqual(entries, [{ from: 1, to: 1, text: 'Bir' }, { from: 2, to: 2, text: 'İki' }]);
});

test('meal: birlikte çevrilmiş ayetler tek parça olur ve baştaki numaralar atılır', () => {
  const { entries } = parseMealPage(mealPage({
    body: '{{kısım||1}}{{kısım||2}}1,2. Hep onlar\n{{kısım||3-4}}Ve o\n{{kısım||5}}{{kısım||,}}\n{{kısım||6}}Son'
  }));
  assert.deepEqual(entries, [
    { from: 1, to: 2, text: 'Hep onlar' },
    { from: 3, to: 4, text: 'Ve o' },
    { from: 5, to: 6, text: 'Son' }
  ]);
});

test('meal: ardışık olmayan numaralar aynı nakaratı ayrı ayrı alır', () => {
  const { entries } = parseMealPage(mealPage({ body: '{{kısım||1}}{{kısım||3}}Nakarat\n{{kısım||2}}Ara' }));
  assert.deepEqual(entries, [
    { from: 1, to: 1, text: 'Nakarat' },
    { from: 2, to: 2, text: 'Ara' },
    { from: 3, to: 3, text: 'Nakarat' }
  ]);
});

test('meal: aynı metinle tekrar eden ayet atlanır, farklı metinle tekrar raporlanır', () => {
  const same = parseMealPage(mealPage({ body: '{{kısım||1}}Bir\n{{kısım||2}}İki{{kısım||1}}Bir' }));
  assert.deepEqual(same.entries.map(entry => entry.from), [1, 2]);
  assert.deepEqual(same.duplicates, []);
  const different = parseMealPage(mealPage({ body: '{{kısım||1}}Bir\n{{kısım||1}}Başka' }));
  assert.deepEqual(different.duplicates, [1]);
});

test('meal: kapsama denetimi eksik ve tekrarlanan ayetleri bulur', () => {
  assert.deepEqual(checkMealCoverage([{ from: 1, to: 2, text: 'a' }, { from: 3, to: 3, text: 'b' }], 3), []);
  assert.deepEqual(
    checkMealCoverage([{ from: 1, to: 2, text: 'a' }, { from: 2, to: 2, text: 'b' }], 4),
    ['eksik ayetler 3, 4', 'tekrarlanan ayetler 2']
  );
});

test('meal: sure numarası notu boş sayfa komşusundan bulunur', () => {
  const pages = [
    { title: "Kur'an/A", wikitext: mealPage({ sura: 5, next: "[[Kur'an/B|B]]", body: '{{kısım||1}}a' }) },
    { title: "Kur'an/B", wikitext: mealPage({ notes: '', previous: "[[Kur'an/A|A]]", body: '{{kısım||1}}b' }) }
  ];
  const { bySura, problems } = parseMealPages(pages, new Map([[5, 1], [6, 1]]));
  assert.deepEqual(problems, []);
  assert.equal(bySura.get(6).page.title, "Kur'an/B");
});

test('tanzil: satırlar sureye göre toplanır, telif notu ayrılır ve zorunludur', () => {
  const { ayat, notice } = parseTanzilText('1|1|a\n1|2|b\n2|1|c\n\n#====\n#  Copyright Tanzil Project\n#====\n');
  assert.deepEqual([...ayat], [[1, ['a', 'b']], [2, ['c']]]);
  assert.equal(notice, 'Copyright Tanzil Project');
  assert.throws(() => parseTanzilText('1|1|a\n'), /telif notu/);
  assert.throws(() => parseTanzilText('1|2|a\n# Tanzil Project'), /sırası bozuk/);
});

test('tanzil: sayfa/cüz bulucu ayetin içinde bulunduğu parçayı verir, çağrı sırası önemsiz', () => {
  const pageOf = createLocator([{ index: 1, sura: 1, aya: 1 }, { index: 2, sura: 2, aya: 1 }, { index: 3, sura: 2, aya: 6 }]);
  assert.equal(pageOf(2, 10), 3);
  assert.equal(pageOf(1, 7), 1);
  assert.equal(pageOf(2, 5), 2);
  assert.equal(pageOf(2, 6), 3);
});

test('tanzil: veri dosyası sure, cüz ve secde bilgisini verir', () => {
  const suras = Array.from({ length: 114 }, (_, i) => `<sura index="${i + 1}" ayas="1" name="x" type="Meccan" order="1" />`);
  const juzs = Array.from({ length: 30 }, (_, i) => `<juz index="${i + 1}" sura="${i + 1}" aya="1" />`);
  const metadata = parseTanzilMetadata(
    `${suras.join('\n')}\n${juzs.join('\n')}\n<page index="1" sura="1" aya="1" />\n<sajda index="1" sura="7" aya="206" type="recommended" />`
  );
  assert.equal(metadata.suras.length, 114);
  assert.equal(metadata.juzs[29].sura, 30);
  assert.deepEqual(metadata.sajdas, [{ sura: 7, aya: 206, type: 'recommended' }]);
});
