const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'src', 'client', 'shared', 'arabic-marks.js'), 'utf8');
const window = {};
vm.runInNewContext(source, { window });
const parts = word => JSON.parse(JSON.stringify(window.RoTaKipArabicMarks.parts(word)));
const signs = word => parts(word).flatMap(part => (typeof part === 'string' ? [] : [...part.below, ...part.after]).map(item => item.sign));
const join = word => parts(word).map(part => (typeof part === 'string'
  ? part : part.text + [...part.below, ...part.after].map(item => item.char).join(''))).join('');

test('duraklar Türk mushafındaki harfleriyle çizilir', () => {
  assert.deepEqual(signs('نَسْتَعِينُۜ'), ['ط']);
  assert.deepEqual(signs('قَبْلِكَۚ'), ['ج']);
  assert.deepEqual(signs('سَاهُونَۙ'), ['لا']);
  assert.deepEqual(signs('غِشَاوَةٌۘ'), ['ز']);
  assert.deepEqual(signs('مَثَلاًۢ'), ['م']);
  assert.deepEqual(signs('مُؤْمِنُونَ۟'), ['ع']);
});

test('çeken esre, med ve kasr ait olduğu harfin altındadır', () => {
  const [before, letter, after] = parts('الَّذ۪ى');
  assert.equal(before, 'الَّ');
  assert.deepEqual([letter.text, letter.below[0].kind, letter.below[0].sign], ['ذ', 'kasra', '\u0670']);
  assert.equal(after, 'ى');
  assert.deepEqual(signs('يُرَٓاؤُ۫نَۙ'), ['مد', 'لا']);
  assert.deepEqual(signs('اُو۬لٰٓئِكَ'), ['قصر']);
  // Risale-i Nur aynı esreyi başka bir karakterle yazar.
  assert.deepEqual(signs('الرَّحٖيمِ'), ['\u0670']);
});

test('şeddeli esre harfin altına ayrılır, şeddeli üstün olduğu gibi kalır', () => {
  assert.equal(parts('يُكَذِّبُ').find(part => part.text)?.splitKasra, true);
  assert.deepEqual(parts('اِنَّ'), ['اِنَّ']);
});

test('lâm-elifin küçük elifi ayrıca çizilir, tek başına elifinki çizilmez', () => {
  assert.equal(parts('الْاٰخِرِ').find(part => part.text)?.below[0].kind, 'dagger');
  assert.deepEqual(parts('اٰمَنُوا'), ['اٰمَنُوا']);
});

test('imâle ve işmâm gibi notlar ardından gelen karakterle tek işarettir', () => {
  assert.deepEqual(signs('مَجْرٰۭۙيهَا'), ['اماله']);
  assert.deepEqual(signs('تَأْمَنَّۭۖا'), ['اشمام']);
});

test('metin değişmez: vurguların ve aramanın karakter konumları aynı kalır', () => {
  for (const word of ['يُرَٓاؤُ۫نَۙ', 'رَيْبَۚۛ', 'رُسُلِه۪۠', 'الْاٰخِرَةِۜ', 'يُكَذِّبُ', 'مَجْرٰۭۙيهَا', 'خَيْرٌۨ']) assert.equal(join(word), word);
});
