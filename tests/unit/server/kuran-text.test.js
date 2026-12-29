const assert = require('node:assert/strict');
const test = require('node:test');
const { applyTurkishSpelling, cleanAyah } = require('../../../scripts/kuran-text');

// Şedde ile harekenin yazılış sırası çizimi etkilemez; karşılaştırma Unicode'un standart sırasıyla yapılır.
const same = (actual, expected) => assert.equal(actual.normalize('NFC'), expected.normalize('NFC'));

test('kaynaktaki biçim kusurları giderilir, harf ve hareke değişmez', () => {
  same(cleanAyah('الٓمٓ ۚ'), 'الٓمٓۚ');
  same(cleanAyah('الٓمٓرٰ ۠تِلْكَ'), 'الٓمٓرٰ۠ تِلْكَ');
  same(cleanAyah('لَا\u00a0يُظْلَمُونَ  وَهُمْ'), 'لَا يُظْلَمُونَ وَهُمْ');
  same(cleanAyah('عَدُواًّ'), 'عَدُو\u0651\u064Bا');
  same(cleanAyah('اَذًۙى لَهُمْ'), 'اَذًىۙ لَهُمْ');
  same(cleanAyah('مُقْتَصِدٌۚوَمِنْهُمْ'), 'مُقْتَصِدٌۚ وَمِنْهُمْ');
  same(cleanAyah('جِهَادِه۪ۜ'), 'جِهَادِه۪ۜ');
  same(cleanAyah('الَّذ۪ي ف۪يهَا'), 'الَّذ۪ى ف۪يهَا');
});

test('okuyuş notu taşıyan kelimeler ve birleşmeyen yazım korunur', () => {
  same(cleanAyah('تَأْمَنَّۭۖا'), 'تَأْمَنَّۭۖا');
  same(cleanAyah('اِلْ\u200cيَاس۪ينَ'), 'اِلْ\u200cيَاس۪ينَ');
  same(cleanAyah('مَرْقَدِنَ۔اۢ هٰذَا'), 'مَرْقَدِنَا۔ۢ هٰذَا');
  same(cleanAyah('رَا\u200cكِعاً'), 'رَاكِعاً');
});

function fixture() {
  const sections = Array.from({ length: 114 }, (_, i) => ({
    index: i + 1, besmele: [1, 9].includes(i + 1) ? 'yok' : 'ayet-basi',
    ayat: [{ n: 1, page: 1, ar: [1, 9].includes(i + 1) ? 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ' : 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ أَرَءَيْتَ ٱلَّذِى يُكَذِّبُ بِٱلدِّينِ' }]
  }));
  const surahs = sections.map(({ index }) => ({
    id: index, verses: [{ verse_number: 1, verse: [1, 9].includes(index) ? 'بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّح۪يمِ' : 'اَرَاَيْتَ الَّذ۪ي يُكَذِّبُ بِالدّ۪ينِۜ' }]
  }));
  return { sections, surahs };
}

test('besmele ilk ayetin başında kalır, ayetin diğer bilgileri korunur', () => {
  const { sections, surahs } = fixture();
  const result = applyTurkishSpelling(sections, surahs);
  const { ar, ...rest } = result[106].ayat[0];
  assert.deepEqual(rest, { n: 1, page: 1 });
  same(ar, 'بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّح۪يمِ اَرَاَيْتَ الَّذ۪ى يُكَذِّبُ بِالدّ۪ينِۜ');
});

test('harfi farklı ayet aktarımı durdurur', () => {
  const { sections, surahs } = fixture();
  surahs[106].verses[0].verse = 'اَرَاَيْتَ الَّذ۪ي يُكَذِّبُ بِالْحَقِّۜ';
  assert.throws(() => applyTurkishSpelling(sections, surahs), /107:1/);
});
