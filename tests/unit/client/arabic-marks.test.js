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
  ? part : (part.source || part.text) + [...part.below, ...part.after].map(item => item.char).join(''))).join('');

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
  assert.deepEqual(signs('يُرَٓاؤُ۫نَۙ'), ['\u0653', 'مد', 'لا']);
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

test('harekenin üstündeki med harekeden yukarıda çizilir', () => {
  const raised = word => parts(word).flatMap(part => part.below || []).filter(item => item.kind === 'mark');
  assert.equal(parts('مَٓا')[0].text, 'مَ');
  assert.equal(raised('مَٓا')[0].sign, '\u0653');
  // Damme üstünden, şedde ise harekeden daha çok yer ister.
  assert.ok(raised('مُٓوا')[0].y > raised('مَٓا')[0].y);
  assert.ok(raised('مَّٓا')[0].y > raised('مُٓوا')[0].y);
  // Küçük elifin üstündeki medi yazı tipi doğru yere koyar.
  assert.deepEqual(parts('عَلٰٓى'), ['عَلٰٓى']);
});

test('medli lâm-elif tek çizim kalır, medi üstüne ayrıca çizilir', () => {
  const [alone] = parts('لَٓا');
  assert.deepEqual([alone.source, alone.text, alone.below[0].sign], ['لَٓا', 'لَا', '\u0653']);
  // Önceki harfe bağlanan lâm-elif bağlı biçimiyle çizilir.
  assert.equal(parts('بَلَٓاءٌ').find(part => part.source).text, '\u200Dلَا');
  assert.equal(parts('اٰلَٓاءِ').find(part => part.source).text, 'لَا');
  // Elifin kendi işareti de iki harfi ayırmaz; ardındaki durak ayrıca çizilir.
  for (const word of ['بِالْاٰخِرَةِ', 'الْا۪يمَانِ', 'وَمَلَا۬ئِكَتِه۪', 'لَٓاۙ']) {
    assert.match(parts(word).find(part => part.source).text, /ل[\u064B-\u0652]*ا$/u, word);
  }
  assert.deepEqual(signs('لَٓاۙ'), ['\u0653', 'لا']);
});

test('uzatma çizgisinin hemzesi çizginin, harekesi hemzenin üstündedir', () => {
  const [hamza, vowel] = [...parts('يَسْـَٔلُونَكَ').find(part => part.below)?.below || []].sort((a, b) => a.y - b.y);
  assert.deepEqual([hamza.sign, vowel.sign], ['\u0654', '\u064E']);
  assert.ok(hamza.y > 0.1 && vowel.y > hamza.y + 0.2);
});

test('imâle ve işmâm gibi notlar ardından gelen karakterle tek işarettir', () => {
  assert.deepEqual(signs('مَجْرٰۭۙيهَا'), ['اماله']);
  assert.deepEqual(signs('تَأْمَنَّۭۖا'), ['اشمام']);
});

test('metin değişmez: vurguların ve aramanın karakter konumları aynı kalır', () => {
  for (const word of ['يُرَٓاؤُ۫نَۙ', 'رَيْبَۚۛ', 'رُسُلِه۪۠', 'الْاٰخِرَةِۜ', 'يُكَذِّبُ', 'مَجْرٰۭۙيهَا', 'خَيْرٌۨ', 'اِلَّٓا', 'لَٓاۙ', 'الْا۪يمَانِ', 'بَلَٓاءٌ', 'السَّيِّـَٔاتِ', 'رَسُولِهٖٓ', 'اِنِّٓى']) assert.equal(join(word), word);
});
