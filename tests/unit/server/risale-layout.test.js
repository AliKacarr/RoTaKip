'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseChapter } = require('../../../scripts/risale-markdown');
const { buildLayout } = require('../../../scripts/risale-layout');
const { prepareBook } = require('../../../scripts/preview-risale-layout');

const before = 'Kâtipler bir fotoğraf kurmuşlar ki';
const after = 'bütün hadiseleri kaydetmişler.';
const explanation = 'Bu açıklama iki satırlık bir örnektir.';
const chapter = text => parseChapter(text, '10 Örnek.md');
const page = (index, ...lines) => ({
  book: 'sozler', index, blocks: lines.map(text => ({ t: 'p', text }))
});
const book = {
  kind: 'risale', slug: 'sozler', unit: 'sayfa', sources: [{ key: 'rnk' }],
  contentVersion: 'ilk', pageCount: 1, firstPage: 59, lastPage: 59
};
const source = chapter(before + ' [^hâşiye3] ' + after + '\n\n[^hâşiye3]: ' + explanation);

test('Markdown bağlantısı dijital RNK metnindeki asıl açıklamayı bulur ve blok değişmez', () => {
  const note = 'Bu açıklama iki satırlık bir örnektir!';
  const original = page(59, before + ' ½Hâşiye:½ ' + note + ' ' + after);
  const copy = structuredClone(original);
  const { layouts, stats } = buildLayout([original], [source]);
  const [entry] = layouts.get(59)[0].notes;
  assert.equal(entry.label, '3');
  assert.equal(entry.text, note);
  assert.equal(original.blocks[0].text.slice(entry.start, entry.end), '½Hâşiye:½ ' + note);
  assert.equal(stats.matched, 1);
  assert.deepEqual(original, copy);
});

test('Arapça blok ve sayfa sonunu aşan hâşiye her sayfadan tam açılabilir', () => {
  const arabic = 'اَلْحَمْدُ لِلّٰهِ';
  const paragraphs = ['Bu bir açıklama.', arabic, 'Devamı bu satırdadır.'];
  const md = chapter(before + ' [^hâşiye4] ' + after +
    '\n\n[^hâşiye4]: ' + paragraphs[0] + '\n\n<p dir="rtl">' + arabic + '</p>\n\n' + paragraphs[2]);
  const first = page(59, before + ' ' + paragraphs[0], arabic);
  first.blocks[1].t = 'ar';
  const { layouts, noteParagraphs } = buildLayout([first, page(60, paragraphs[2] + ' ' + after)], [md]);
  const note = layouts.get(59)[0].notes[0];
  assert.equal(note.text, paragraphs.join(' '));
  assert.deepEqual(noteParagraphs.get(note.text), [note.text.indexOf(arabic), note.text.indexOf(paragraphs[2])]);
  assert.deepEqual(layouts.get(59)[1].notes[0], { start: 0, end: arabic.length });
  assert.equal(layouts.get(60)[0].notes[0].text, note.text);
  assert.equal(layouts.get(60)[0].notes[0].end, paragraphs[2].length);
});

test('Bağlamı belirsiz, farklı veya eksik açıklamalar metinden çıkarılmaz', () => {
  const text = [before, explanation, after].join(' ');
  for (const raw of [text + ' ' + text, 'Başka bir yer. ' + explanation, text.replace('iki', 'üç')]) {
    const { review, stats } = buildLayout([page(1, raw)], [source]);
    assert.equal(stats.matched, 0);
    assert.equal(review[0].id, 'hâşiye3');
  }
  const missing = chapter(before + ' [^hâşiye8] ' + after);
  assert.equal(buildLayout([page(1, text)], [missing]).review.length, 1);
  assert.throws(() => chapter('[^a]: açıklama\n[^a]: ikinci açıklama'), /Yinelenen/);
});

test('Aynı numaralı hâşiyeler bölüm sınırlarında ayrılır ve çakışan kayıtlar atlanır', () => {
  const duplicate = page(1, [before, explanation, after].join(' '));
  const collision = buildLayout([duplicate], [source, source]);
  assert.equal(collision.stats.matched, 0);
  assert.equal(collision.review.length, 2);
  const other = 'Aynı numara farklı bir metinle kullanılır.';
  const second = chapter(before + ' [^hâşiye3] ' + after + '\n[^hâşiye3]: ' + other);
  const result = buildLayout([duplicate, page(2, [before, other, after].join(' '))], [source, second]);
  assert.equal(result.stats.matched, 2);
  assert.equal(result.layouts.get(2)[0].notes[0].text, other);
});

test('Satır içi Obsidian hâşiyesi aynı dosyanın numaralı dipnotlarıyla karışmaz', () => {
  const inline = chapter(before + '\n\n^[*Hâşiye:* ' + explanation + ']\n\n' + after +
    '\n\nBir başka cümle. [^hâşiye3]\n\n[^hâşiye3]: Ayrı bir not.');
  const { layouts, stats } = buildLayout([page(1, [before, 'Hâşiye:', explanation, after].join(' '))], [inline]);
  assert.equal(stats.notes, 2);
  assert.equal(layouts.get(1)[0].notes[0].label, '4');
  assert.equal(layouts.get(1)[0].notes[0].text, explanation);
});

test('Elle kontrol edilen sayfa değiştiğinde eski konumla metin gizlenmez', () => {
  const changed = parseChapter(before + ' [^hâşiye4] ' + after + '\n\n[^hâşiye4]: ' + explanation, '20 Bölüm.md');
  const result = buildLayout([page(271, [before, explanation, after].join(' '))], [changed]);
  assert.equal(result.stats.matched, 0);
  assert.equal(result.review.length, 1);
});

test('Başlık, paragraf ve vurgular özgün karakter konumlarında kalır', () => {
  const intro = 'Yeni konuya geçelim.';
  const title = 'İkinci Başlık';
  const line = 'Başlangıç sözü şimdi farklı bir paragrafta yer alır.';
  const text = [intro, title, line, after].join(' ');
  const md = chapter('---\ntags: örnek\n---\n' + intro + '\n\n## ' + title + '\n\n' +
    line.replace('Başlangıç', '**Başlangıç**').replace('farklı', '*farklı*') + '\n\n' + after);
  const block = buildLayout([page(1, text)], [md]).layouts.get(1)[0];
  assert.deepEqual(block.lines, [
    { at: text.indexOf(title), kind: 'h' }, { at: text.indexOf(line), kind: 'p' },
    { at: text.indexOf(after), kind: 'p' }
  ]);
  assert.deepEqual(block.styles.map(s => [s.kind, text.slice(s.start, s.end)]), [['bold', 'Başlangıç'], ['italic', 'farklı']]);
});

test('Önizleme RNK sayfa aralığını doğrular, sürüm kararlıdır ve tekrar aktarım gerektirmez', () => {
  const original = page(59, [before, explanation, after].join(' '));
  const plan = prepareBook(book, [original], [source]);
  assert.notEqual(plan.version, book.contentVersion);
  assert.equal(plan.changes.length, 1);
  const previous = { ...book, risaleLayoutBaseVersion: plan.base, contentVersion: plan.version };
  const updated = { ...original, risaleLayout: plan.changes[0].layout };
  const repeat = prepareBook(previous, [updated], [source]);
  assert.equal(repeat.changes.length, 0);
  assert.equal(plan.version, repeat.version);
  assert.throws(() => prepareBook(book, [{ ...original, index: 2 }], [source]), /sayfa/);
  assert.throws(() => prepareBook({ ...book, kind: 'kuran' }, [original], [source]), /RNK/);
  assert.throws(() => prepareBook(book, [original], []), /eşleşmedi/);
});
