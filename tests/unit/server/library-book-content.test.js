'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { existsSync, readFileSync } = require('node:fs');
const path = require('node:path');
const { buildTafsir, buildTesbihat, translateSection } = require('../../../scripts/library-book-content');

const directory = path.resolve(__dirname, '../../../json-main');
test('yerel Elmalılı dizini 114 surede her ayeti bir kez kapsar', { skip: !existsSync(directory) }, () => {
  const chapters = [];
  let total = 0;
  for (let index = 1; index <= 114; index++) {
    const { verses } = JSON.parse(readFileSync(path.join(directory, 'sure', index + '.json'), 'utf8'));
    const markdown = readFileSync(path.join(directory, 'tafseer', 'elmalili', index + '.md'), 'utf8');
    const ranges = buildTafsir({ index, ayahCount: verses.length }, markdown);
    let next = 1;
    for (const range of ranges) {
      assert.equal(range.from, next);
      next = range.to + 1;
      total += range.to - range.from + 1;
    }
    assert.equal(next, verses.length + 1);
    chapters[index] = ranges;
  }
  assert.equal(total, 6236);
  const kursi = chapters[2].find(range => range.from === 255);
  assert.equal(kursi.to, 255);
  assert.match(kursi.paragraphs.join(' '), /KAYYÛM/);
  assert.equal(chapters[36][0].to, 3);
  assert.equal(chapters[19].find(range => range.from === 16).mealOnly, true);
  assert.deepEqual(chapters[42].find(range => range.from === 9).paragraphs, []);
  assert.match(chapters[112][1].paragraphs[0], /sameddir/);
  assert.equal(chapters[114].at(-1).from, 6);
});

test('tefsir dizini tekrarlanan meal ve dipnotları ayırır, kaynak değişirse aktarımı durdurur', () => {
  const text = ['1-2- Ortak açıklama', 'İkinci paragraf', 'Meâl-i Şerifi', '3- Yalnız meal'];
  const markdown = ['1- Sure', '---', ...text, '---', 'Bağlantı', 'İletişim'].join('\n\n');
  const section = { index: 1, ayahCount: 3 };
  const hash = createHash('sha256').update(JSON.stringify(text)).digest('hex').slice(0, 16);
  const entry = { hash, groups: [[1, 0, 2], [3, 3, 4, 1]] };
  assert.deepEqual(buildTafsir(section, markdown, entry), [
    { from: 1, to: 2, paragraphs: text.slice(0, 2) },
    { from: 3, to: 3, paragraphs: text.slice(3), mealOnly: true }
  ]);
  assert.throws(() => buildTafsir(section, markdown.replace('Ortak', 'Yeni'), entry), /uyuşmuyor/);
  assert.throws(() => buildTafsir(section, markdown, { hash, groups: [[1, 0, 4], [3, 3, 4]] }), /aralığı/);
});

test('mealler ayet anahtarıyla doğrulanır, her çevirinin ortak ayet aralığı ayrıdır', () => {
  const section = { index: 2, ayahCount: 2, ayat: [
    { n: 1, ar: 'ا', page: 2, juz: 1, meal: 'Eski', mealTo: 2 },
    { n: 2, ar: 'ب', page: 2, juz: 1, mealFrom: 1 }
  ] };
  const verses = [1, 2].map(n => ({
    verseKey: '2:' + n, verseNumber: n,
    turkish: { diyanet_vakfi: 'Yeni ' + n, omer_nasuhi_bilmen: '(1-2) Ortak', hayrat_nesriyat: 'Tekrar' }
  }));
  const result = translateSection(section, verses);
  const [first, second] = result.ayat;
  assert.equal(first.meal, 'Yeni 1');
  assert.equal(second.meal, 'Yeni 2');
  assert.equal(first.mealTo, undefined);
  assert.equal(second.mealFrom, undefined);
  assert.deepEqual(first.translations.omer_nasuhi_bilmen, { meal: 'Ortak', mealTo: 2 });
  assert.deepEqual(second.translations.omer_nasuhi_bilmen, { mealFrom: 1 });
  assert.equal(second.translations.hayrat_nesriyat.meal, 'Tekrar');
  assert.equal(second.page, 2);
  assert.equal(second.ar, 'ب');
  assert.equal(JSON.stringify(translateSection(result, verses)), JSON.stringify(result));
  assert.throws(() => translateSection(section, verses.reverse()), /Ayet sırası/);
});

test('Tesbihat beş vakti sıralar, yönergeyi bir kez ve her duayı okunuşuyla verir', () => {
  const docs = ['ikindi', 'sabah', 'yatsi', 'aksam', 'ogle'].flatMap(vakit =>
    ['uzun', 'arapca-uzun'].map(tur => ({
      vakit, tur, adimlar: [
        { bolum: 'ana', tur: 'turkce', metin: 'Üç defa' },
        { bolum: 'ana', tur: 'arapca', metin: tur === 'uzun' ? 'Okunuş' : 'نص' }
      ]
    })));
  const { book, sections } = buildTesbihat(docs);
  assert.deepEqual(book.toc.filter(entry => entry.level === 1).map(entry => entry.title), [
    'Sabah Tesbihatı', 'Öğle Tesbihatı', 'İkindi Tesbihatı', 'Akşam Tesbihatı', 'Yatsı Tesbihatı'
  ]);
  assert.deepEqual(sections.map(section => section.index), [1, 2, 3, 4, 5]);
  assert.deepEqual(sections[0].blocks.slice(1), [
    { t: 'p', text: 'Üç defa' }, { t: 'ar', text: 'نص' }, { t: 'pronunciation', text: 'Okunuş' }
  ]);
  assert.throws(() => buildTesbihat(docs.slice(1)), /eksik/);
});
