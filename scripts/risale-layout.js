'use strict';

const { createHash } = require('node:crypto');
const { fold, normalizeLetter } = require('./risale-markdown');
const checkedRanges = require('./data/risale-layout-ranges.json');

// Satırlar, vurgular ve dipnotlar özgün blokların UTF-16 konumlarını kullanır.
// Bir sayfa sonu veya Arapça blok bir hâşiyeyi ortasından bölebilir.
function indexPages(pages) {
  const blocks = [];
  const chunks = [];
  let offset = 0;
  for (const page of pages) {
    page.blocks.forEach(({ t, text }, index) => {
      blocks.push({ page: page.index, index, t, start: offset, end: offset + text.length });
      chunks.push(text);
      offset += text.length + 1;
    });
  }
  const raw = chunks.join(' ');
  const positions = new Uint32Array(raw.length + 1);
  let length = 0;
  let text = '';
  for (let i = 0; i < raw.length;) {
    const char = String.fromCodePoint(raw.codePointAt(i));
    const value = normalizeLetter(char);
    text += value;
    for (let j = 0; j < value.length; j++) positions[length++] = i;
    i += char.length;
  }
  positions[length] = raw.length;

  function blockAt(at) {
    let low = 0;
    let high = blocks.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (blocks[mid].end <= at) low = mid + 1;
      else high = mid;
    }
    return low;
  }

  // Satır başındaki tırnaklar ve kapanıştaki harekeler kendi kelimelerinde kalsın.
  function startAt(at) {
    let start = positions[at];
    while (start && /[“‘"«(\[—]/u.test(raw[start - 1])) start--;
    return start;
  }

  function endAt(at) {
    let end = positions[at - 1] + 1;
    while (end < raw.length && /[\p{M}\uDC00-\uDFFF]/u.test(raw[end])) end++;
    return end;
  }

  return { raw, text, blocks, blockAt, startAt, endAt };
}

// Kısa veya tekrarlanan bir başlığı yalnızca çevresindeki metinle birlikte bağla.
function locate(text, source, at) {
  const right = source.slice(at, at + 32);
  const left = source.slice(Math.max(0, at - 16), at);
  for (const [before, after] of [['', right], [left, right.slice(0, 16)]]) {
    const needle = before + after;
    if (needle.length < 16 || !after) continue;
    const pos = text.indexOf(needle);
    if (pos >= 0 && text.indexOf(needle, pos + 1) < 0) return pos + before.length;
  }
  return -1;
}

function findNote(book, chapter, note) {
  const { text, raw, startAt, endAt } = book;
  const { body, at } = note;
  if (!body) return null;
  const before = chapter.text.slice(Math.max(0, at - 24), at);
  const after = chapter.text.slice(at, at + 24);
  let found;
  // İki baskıda farklı olan metinleri kesme. Kısa ifadelerde iki yan da aynı olmalı.
  for (let pos = text.indexOf(body); pos >= 0; pos = text.indexOf(body, pos + 1)) {
    const end = pos + body.length;
    let start = startAt(pos);
    const header = raw.slice(Math.max(0, start - 24), start).match(/(?:½\s*)?H[âa]şiye\s*(\d+)?\s*:\s*½?\s*$/iu);
    const prefix = header?.[0] || '';
    const preceding = pos - fold(prefix).length;
    const left = before.length >= 10 && text.slice(Math.max(0, preceding - before.length), preceding) === before;
    const right = after.length >= 10 && text.startsWith(after, end);
    // Bazı baskılarda bir işarette art arda birkaç numaralı açıklama yer alır.
    const numbered = header?.[1] && note.label.endsWith('.' + header[1]) && body.length >= 40;
    if (!(left || right || numbered) || (body.length < 16 && !(left && right))) continue;
    start -= prefix.length;
    let stop = endAt(end);
    while (stop < raw.length && /[.,!?;:…»”’")\]½]/u.test(raw[stop])) stop++;
    if (found || /[\p{L}\p{N}]/u.test(raw[start - 1] || '') || /[\p{L}\p{N}]/u.test(raw[stop] || '')) return null;
    const noteText = raw.slice(start + prefix.length, stop);
    if (fold(noteText) !== body) return null;
    found = { start, end: stop, label: note.label, text: noteText.replace(/½/g, '') };
  }
  return found;
}

// İki baskıda yazımı veya konumu değişen hâşiyeler elle karşılaştırıldı.
// Anahtar kitap/dosya numarası/hâşiye. Bitiş konumu aralığın dışındadır.
// Hem Markdown açıklaması hem de RNK sayfası aynıysa bu aralığı kullan.
function checkedNote(book, pages, note, range) {
  const [index, first, from, last, to, checksum] = range;
  const page = pages.find(item => item.index === index);
  if (!page || !note.body) return null;
  const texts = page.blocks.map(block => block.text);
  const hash = createHash('sha256').update(JSON.stringify([note.body, texts])).digest('hex').slice(0, 20);
  if (checksum !== hash || from < 0 || from > texts[first]?.length || to > texts[last]?.length) return null;
  const blocks = book.blocks.filter(block => block.page === index);
  if (!blocks[first] || !blocks[last]) return null;
  const start = blocks[first].start + from;
  const end = blocks[last].start + to;
  if (start === end) {
    // Hubab: RNK'da yalnız Farsça metin var. Açıklama ana metne eklenmez.
    return { start, end, label: note.label, text: note.original, credit: 'Hizmet Vakfı ve DİB · 2016' };
  }
  const text = book.raw.slice(start, end).replace(/^Hâşiye:\s*/iu, '').replace(/½/g, '');
  return { start, end, label: note.label, text };
}

// Markdown'daki satır başlarını RNK'nın noktalama ve harekelerini koruyarak bul.
// Basımlar farklıysa yalnızca bağlamı tek bir konumla eşleşen ayrımları kullan.
function paragraphStarts(original, text) {
  if (!original?.includes('\n')) return [];
  const lines = original.replace(/^H[âa]şiye\s*:\s*/iu, '').split(/\n+/).map(fold).filter(Boolean);
  if (lines.length < 2) return [];
  const source = lines.join('');
  const target = indexPages([{ blocks: [{ text }] }]);
  const exact = source.endsWith(target.text);
  const starts = [];
  let at = 0;
  for (const line of lines.slice(0, -1)) {
    at += line.length;
    // İmza listesi farklı dizilmiş olsa bile önündeki ortak cümleyi ayır.
    const samePrefix = at >= 16 && target.text.startsWith(source.slice(0, at + 4));
    let pos = at;
    if (exact) pos -= source.length - target.text.length;
    else if (!samePrefix) pos = locate(target.text, source, at);
    if (pos <= 0) continue;
    const start = target.startAt(pos);
    if (start > (starts.at(-1) || 0) && /\s/u.test(text[start - 1])) starts.push(start);
  }
  return starts;
}

function buildLayout(pages, chapters) {
  const book = indexPages(pages);
  const layouts = new Map();
  const noteParagraphs = new Map();
  const review = [];
  const stats = { notes: 0, matched: 0, reviewed: 0, supplemental: 0, paragraphs: 0, headings: 0, arabic: 0, emphasis: 0 };

  function layoutFor(block) {
    if (!layouts.has(block.page)) layouts.set(block.page, {});
    const page = layouts.get(block.page);
    return page[block.index] ||= {};
  }

  const candidates = [];
  for (const chapter of chapters) {
    for (const id of chapter.unused) review.push({ file: chapter.file, id, reason: 'Metinde işareti yok' });
    for (const note of chapter.notes) {
      stats.notes++;
      const range = checkedRanges[[pages[0].book, note.file.split(' ')[0], note.label].join('/')];
      const match = range ? checkedNote(book, pages, note, range) :
        findNote(book, chapter, note) || (note.alternate && findNote(book, chapter, { ...note, body: note.alternate }));
      const source = { file: chapter.file, id: note.id };
      if (match) candidates.push({ ...match, source, reviewed: Boolean(range), original: note.original });
      else review.push({ ...source, reason: 'Metin ve bağlam tek bir yerde doğrulanamadı' });
    }
  }
  candidates.sort((a, b) => a.start - b.start);
  let previousEnd = 0;
  for (const [i, note] of candidates.entries()) {
    const { start, end, label, text, source } = note;
    const overlap = previousEnd > start || candidates[i + 1]?.start < end;
    previousEnd = Math.max(end, previousEnd);
    const affected = book.blocks.slice(book.blockAt(start === end ? start - 1 : start), book.blockAt(end - 1) + 1);
    if (overlap || !affected.length || affected.some(block => block.t === 'resim')) {
      review.push({ ...source, reason: 'Çakışan aralık veya resim' });
      continue;
    }
    let page;
    for (const block of affected) {
      const layout = layoutFor(block);
      const piece = { start: Math.max(0, start - block.start), end: Math.min(end, block.end) - block.start };
      // Tam açıklama her sayfada bir kez bulunur. Tek sayfa ve çevrimdışı paket aynı çalışır.
      if (page !== block.page) Object.assign(piece, { label, text });
      if (note.credit) piece.credit = note.credit;
      page = block.page;
      (layout.notes ||= []).push(piece);
    }
    stats.matched++;
    const starts = paragraphStarts(note.original, text);
    if (starts.length) noteParagraphs.set(text, starts);
    if (note.reviewed) stats.reviewed++;
    if (note.credit) stats.supplemental++;
  }

  for (const chapter of chapters) {
    for (const item of [...chapter.lines, ...chapter.styles]) {
      const { at, end, kind } = item;
      const pos = locate(book.text, chapter.text, at);
      if (pos < 0) continue;
      const start = book.startAt(pos);
      const block = book.blocks[book.blockAt(start)];
      if (!block || block.t === 'resim' || /[\p{L}\p{N}\p{M}]/u.test(book.raw[start - 1] || '')) continue;
      const from = start - block.start;
      const existing = layouts.get(block.page)?.[block.index];
      const style = kind === 'bold' || kind === 'italic';
      const exact = kind !== 'p';
      if (exact && !book.text.startsWith(chapter.text.slice(at, end), pos)) continue;
      const to = exact ? book.endAt(pos + end - at) - block.start : from + 1;
      if (existing?.notes?.some(entry => entry.start < to && entry.end > from)) continue;
      if (style) {
        if (to > block.end - block.start || existing?.styles?.some(entry => entry.start < to && entry.end > from)) continue;
        (layoutFor(block).styles ||= []).push({ start: from, end: to, kind });
        stats.emphasis++;
        continue;
      }
      if (block.t !== 'p' || existing?.lines?.some(line => !line.fallback && line.at === from)) continue;
      if (!from && kind === 'p') continue;
      if (kind !== 'p' && to > block.end - block.start) continue;
      const lines = layoutFor(block).lines ||= [];
      lines.push({ at: from, kind });
      if (kind !== 'p') {
        // Başlıktan sonraki metin eşleşmese de başlık biçimi paragrafın tamamına yayılmaz.
        let next = block.start + to;
        while (next < block.end && !/[\p{L}\p{N}]/u.test(book.raw[next])) next++;
        if (next < block.end) lines.push({ at: next - block.start, kind: 'p', fallback: true });
      }
      stats[kind === 'h' ? 'headings' : kind === 'ar' ? 'arabic' : 'paragraphs']++;
    }
  }

  for (const page of layouts.values()) {
    for (const data of Object.values(page)) {
      if (!data.lines) continue;
      const fixed = data.lines.filter(line => !line.fallback);
      data.lines = data.lines.filter(line => !line.fallback || !fixed.some(other => Math.abs(line.at - other.at) <= 3))
        .sort((a, b) => a.at - b.at).map(({ at, kind }) => ({ at, kind }));
    }
  }
  return { layouts, stats, review, noteParagraphs };
}

module.exports = { buildLayout };
