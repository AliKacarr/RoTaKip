'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const { analyze, buildPassages, buildQuran, parseEntries } = require('../../../scripts/import-risale-ibare');

const ayah = (n, ar, meal, extra = {}) => ({ n, ar, meal, ...extra });
const SURES = [
  { index: 1, title: 'Fâtiha', ayat: [
    ayah(1, 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ', 'Rahmân ve rahîm olan Allah’ın adıyla.'),
    ayah(2, 'ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَٰلَمِينَ', 'Hamd, âlemlerin Rabbi Allah’a mahsustur.')
  ] },
  { index: 2, title: 'Bakara', ayat: [
    ayah(1, 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ الٓمٓ', 'Elif. Lâm. Mîm.'),
    ayah(2, 'ذَٰلِكَ ٱلْكِتَٰبُ لَا رَيْبَ فِيهِ هُدًى لِّلْمُتَّقِينَ', 'O kitap; onda asla şüphe yoktur.')
  ] },
  { index: 3, title: 'Örnek', ayat: [
    ayah(1, 'إِنَّ ٱللَّهَ عَلَىٰ كُلِّ شَىْءٍ قَدِيرٌ وَهُوَ ٱلْغَفُورُ', 'Ortak meal.', { mealTo: 2 }),
    { n: 2, ar: 'وَٱللَّهُ عَلَىٰ كُلِّ شَىْءٍ قَدِيرٌ يَعْلَمُ', mealFrom: 1 },
    ayah(3, 'وَعَسَىٰٓ أَن تَكْرَهُوا۟ شَيْـًٔا وَهُوَ خَيْرٌ لَّكُمْ', 'Hoşlanmadığınız bir şey hakkınızda hayırlı olabilir.')
  ] },
  { index: 4, title: 'Tekrar', ayat: [
    ayah(1, 'فَبِأَىِّ ءَالَآءِ رَبِّكُمَا تُكَذِّبَانِ', 'Rabbinizin hangi nimetlerini yalanlarsınız?'),
    ayah(2, 'إِنَّمَا يُبَايِعُونَ ٱللَّهَ يَدُ ٱللَّهِ فَوْقَ أَيْدِيهِمْ ۚ فَمَن نَّكَثَ', 'Allah’ın eli onların ellerinin üstündedir.'),
    ayah(3, 'فَبِأَىِّ ءَالَآءِ رَبِّكُمَا تُكَذِّبَانِ', 'Rabbinizin hangi nimetlerini yalanlarsınız?')
  ] }
];

function run(texts, manualText = '') {
  const quran = buildQuran(SURES);
  const manual = parseEntries(manualText);
  const pages = [{ title: 'Sözler', index: 7, blocks: texts.map(text => ({ t: 'ar', text })) }];
  const result = analyze(pages, quran, manual);
  return { ...result, quran, manual, refs: result.found.map(item => [item.ref.join(':'), Boolean(item.partial)]) };
}

test('ibare: Risale imlâsı mushaf hattıyla eşleşir, besmele ayrılır, ayet aralığı ve tam ayet bulunur', () => {
  const { refs, stats } = run([
    'بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّحٖيمِ اَلْحَمْدُ لِلّٰهِ رَبِّ الْعَالَمٖينَ',
    'الٓمّٓ ذٰلِكَ الْكِتَابُ لَا رَيْبَ فٖيهِ هُدًى لِلْمُتَّقٖينَ',
    // Aynı ayet iki yerde tam geçer: ilk yer gösterilir.
    'فَبِاَىِّ اٰلَٓاءِ رَبِّكُمَا تُكَذِّبَانِ'
  ]);
  assert.deepEqual(refs, [['1:1:2', false], ['2:1:2', false], ['4:1:1', false]]);
  assert.equal(stats.quran, stats.words);
});

test('ibare: ayetin bir kısmı tek yerde geçmeli; bitişik "و" atlanır, cümle içindeki kısa kesit sayılmaz', () => {
  const { refs, stats, unmatched } = run([
    'عَسٰٓى اَنْ تَكْرَهُوا شَيْئًا وَهُوَ خَيْرٌ لَكُمْ',
    // Kur'an'da iki yerde geçen parça bir ayete bağlanmaz.
    'عَلٰى كُلِّ شَىْءٍ قَدٖيرٌ',
    'يَدُ اللّٰهِ فَوْقَ اَيْدٖيهِمْ',
    // Önündeki kelimeler eşleşmediğinde aynı kısa parça bir başka cümlenin içindedir.
    'قَالَ لَهُمْ يَدُ اللّٰهِ فَوْقَ اَيْدٖيهِمْ'
  ]);
  assert.deepEqual(refs, [['3:3:3', true], ['4:2:2', true]]);
  assert.equal(stats.ambiguous, 1);
  assert.equal(unmatched.size, 2);
  assert.ok([...unmatched.values()].some(item => item.text === 'قَالَ لَهُمْ يَدُ اللّٰهِ فَوْقَ اَيْدٖيهِمْ' && item.where === 'Sözler s. 7'));
});

test('ibare: elle yazılan madde öncelikli, Latin harfli ara ibareleri ayırır, taslak pakete girmez', () => {
  const manualText = [
    '# yorum',
    'onay|لَٓا اِلٰهَ اِلَّا هُوَ|O’ndan başka ilah yoktur.|Kelime-i tevhid',
    'taslak|قُلْ هُوَ اللّٰهُ اَحَدٌ|De ki: O Allah birdir.'
  ].join('\n');
  const result = run(['lisan-ı hal ile لَٓا اِلٰهَ اِلَّاهُوَ ve قُلْ هُوَ اللّٰهُ اَحَدٌ ve الٓمّٓ ذٰلِكَ الْكِتَابُ لَا رَيْبَ فٖيهِ'], manualText);
  assert.equal(result.stats.manual, 3);
  assert.equal(result.manual[0].used, 1);
  // Taslak madde de analizde kullanılır (rapora girmesin diye), pakete girmez.
  assert.equal(result.stats.draft, 4);
  assert.equal(result.manual[1].used, 1);
  assert.equal(result.unmatched.size, 0);
  const passages = buildPassages({ quran: result.quran, quranVersion: 'k1', manual: result.manual, found: result.found });
  assert.deepEqual(passages.entries.filter(entry => entry.meaning).map(entry => entry.meaning), ['O’ndan başka ilah yoktur.']);
  assert.deepEqual(passages.entries.find(entry => entry.ref), { key: 'لمذلكلكتبلريبفيه', ref: [2, 1, 2], partial: true });
  assert.deepEqual(passages.sures, { 2: 'Bakara' });
  assert.deepEqual(Object.keys(passages.ayat), ['2:1', '2:2']);
  assert.equal(passages.contentVersion, buildPassages({ ...result, quranVersion: 'k1' }).contentVersion);
  assert.notEqual(passages.contentVersion, buildPassages({ ...result, quranVersion: 'k2' }).contentVersion);
});

test('ibare: ortak meal aralığıyla gösterilir', () => {
  const { quran } = run([]);
  assert.equal(quran.meals.get('3:1'), '(1-2) Ortak meal.');
  assert.equal(quran.meals.get('3:2'), '(1-2) Ortak meal.');
  assert.equal(quran.meals.get('3:3'), 'Hoşlanmadığınız bir şey hakkınızda hayırlı olabilir.');
});

test('ibare dosyası: bozuk, Latin harfli, iki parçalı ve yinelenen maddeler reddedilir', () => {
  for (const input of [
    'onay|بِسْمِ اللّٰهِ|', 'bilmiyorum|بِسْمِ اللّٰهِ|anlam', 'onay|bismillah|anlam', 'onay|بِسْمِ اللّٰهِ|anlam|kaynak|fazla',
    'onay|بِسْمِ ve اللّٰهِ|anlam', 'onay|۝|anlam',
    'onay|اِلَّا هُوَ|bir\ntaslak|اِلَّاهُوَ|iki'
  ]) {
    assert.throws(() => parseEntries(input), input);
  }
  const file = readFileSync(path.join(__dirname, '../../../scripts/data/risale-ibareler.txt'), 'utf8');
  assert.doesNotThrow(() => parseEntries(file));
});
