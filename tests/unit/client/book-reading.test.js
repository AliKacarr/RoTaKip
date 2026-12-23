'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = readFileSync(resolve(__dirname, '../../../src/client/features/articles/book-reading.js'), 'utf8');
const timeKey = 'rotakip:books:time';

function setup(start = new Date(2026, 11, 20, 14)) {
  let now = start.getTime();
  let id = 0;
  const timers = new Map();
  const storage = new Map();
  const state = { allowed: true, focused: true, timers, storage };
  class FixedDate extends Date {
    static now() { return now; }
  }
  const document = Object.assign(new EventTarget(), {
    hidden: false,
    hasFocus: () => state.focused,
    createElement: () => ({ appendChild() {} }),
    createDocumentFragment: () => ({ children: [], appendChild(node) { this.children.push(node); } })
  });
  const window = Object.assign(new EventTarget(), {
    crypto: { randomUUID: () => 'mark-' + ++id },
    RoTaKipAuthGate: { requireAccount: () => state.allowed },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem(key, value) {
        if (state.full) throw new Error('Kota dolu');
        storage.set(key, value);
      }
    },
    setInterval(callback, period) {
      timers.set(++id, { callback, period, next: now + period });
      return id;
    },
    clearInterval: key => timers.delete(key)
  });
  vm.runInNewContext(source, { window, document, Node: { TEXT_NODE: 3 }, Date: FixedDate, TextEncoder });
  return Object.assign(state, {
    api: window.RoTaKipBookReading,
    saved: () => JSON.parse(storage.get(timeKey) || 'null'),
    fire(type) {
      if (type === 'blur' || type === 'focus') state.focused = type === 'focus';
      if (type === 'hidden' || type === 'visible') {
        document.hidden = type === 'hidden';
        document.dispatchEvent(new Event('visibilitychange'));
      } else window.dispatchEvent(new Event(type));
    },
    advance(seconds) {
      const end = now + seconds * 1000;
      while (timers.size) {
        const next = Math.min(...Array.from(timers.values(), timer => timer.next));
        if (next > end) break;
        now = next;
        for (const timer of timers.values()) {
          if (timer.next !== now) continue;
          timer.next += timer.period;
          timer.callback();
        }
      }
      now = end;
    }
  });
}

test('Harekeli Arapça arama sonucunda eşleşen kelime alıntıda kalır', () => {
  const { matches } = setup().api;
  const ar = 'بَ'.repeat(100) + 'السَّلَامُ' + 'بَ'.repeat(120);
  const hits = matches({ index: 1, ayat: [{ ar, n: 1, page: 1 }] }, 'السلام', 'arapca');
  assert.match(hits[0].text, /السَّلَامُ/u);
});

test('Süre yalnızca görünür ve odaktaki okuyucuda ilerler, kapanışta son saniyeler kaydedilir', () => {
  const env = setup();
  const minutes = [];
  const clock = env.api.clock(value => minutes.push(value));
  clock.start();
  env.fire('focus');
  assert.equal(env.timers.size, 1);
  env.advance(17);
  env.fire('hidden');
  env.fire('focus');
  env.advance(180);
  env.fire('blur');
  env.fire('visible');
  env.advance(50);
  assert.equal(env.saved().ms, 17000);
  env.fire('focus');
  env.advance(44);
  env.fire('blur');
  assert.equal(minutes.at(-1), 1);
  env.advance(65);
  env.fire('focus');
  env.advance(8);
  env.fire('pagehide');
  env.advance(100);
  env.fire('pageshow');
  env.advance(3);
  clock.stop();
  env.fire('focus');
  env.fire('visible');
  env.fire('pageshow');
  env.advance(120);
  assert.equal(env.timers.size, 0);
  assert.equal(env.saved().ms, 72000);
});

test('Aynı gün farklı kitapların süreleri toplanır, aradaki bekleme sayılmaz', () => {
  const env = setup();
  const first = env.api.clock(() => {});
  const minutes = [];
  first.start();
  env.advance(38);
  first.stop();
  env.advance(300);
  const second = env.api.clock(value => minutes.push(value));
  second.start();
  env.advance(82);
  second.stop();
  assert.equal(env.saved().ms, 120000);
  assert.equal(minutes.at(-1), 2);
});

test('Gece yarısını aşan ölçümden yalnızca yeni güne düşen süre kalır', () => {
  const env = setup(new Date(2026, 11, 20, 23, 58, 55));
  const minutes = [];
  const clock = env.api.clock(value => minutes.push(value));
  clock.start();
  env.advance(63);
  assert.equal(minutes.at(-1), 1);
  env.advance(9);
  clock.stop();
  assert.equal(env.saved().day, new Date(2026, 11, 21).getTime());
  assert.equal(env.saved().ms, 7000);
  assert.equal(minutes.at(-1), 0);
});

test('Depolama doluyken okuma süresi kaybolmaz, ilk başarılı yazmada korunur', () => {
  const env = setup();
  const clock = env.api.clock(() => {});
  env.full = true;
  clock.start();
  env.advance(61);
  assert.equal(env.saved(), null);
  env.full = false;
  env.advance(6);
  clock.stop();
  assert.equal(env.saved().ms, 67000);
});

test('Basılı sayfa, alt başlık ve Tesbihat adımı seçilen metnin kendi konumuna göre bulunur', () => {
  const { position, pageName } = setup().api;
  const book = { unit: 'sayfa', toc: [
    { page: 238, title: 'Yirmi Beşinci Lem’a', level: 1 },
    { page: 241, title: 'Dördüncü Deva', level: 2, block: 0 },
    { page: 241, title: 'Beşinci Deva', level: 2, block: 6 },
    { page: 253, title: 'Yirmi Altıncı Lem’a', level: 1 }
  ] };
  const reader = { book, currentPage: 241, step: 6 };
  assert.equal(position(reader).label, 'Yirmi Beşinci Lem’a · Dördüncü Deva');
  const node = { closest: () => ({ dataset: { page: '241', block: '6' } }) };
  assert.deepEqual({ ...position(reader, node) }, { page: 241, step: 7, label: 'Yirmi Beşinci Lem’a · Beşinci Deva' });
  assert.equal(position({ ...reader, currentPage: 254 }).label, 'Yirmi Altıncı Lem’a');
  assert.equal(pageName(book, 241), 's. 241');
  const prayer = { unit: 'vakit', toc: [{ page: 3, level: 1, title: 'İkindi' }, { page: 3, level: 2, block: 4, title: 'Dua' }] };
  assert.equal(position({ book: prayer, currentPage: 3, step: 5 }).label, 'İkindi · Dua');
  assert.equal(position({ book: { unit: 'bab' }, currentPage: 6 }).label, '6. Bâb');
});

test('Aynı Mushaf sayfasında seçim başka sureye geçerse o surenin ayeti kaydedilir', () => {
  const { position } = setup().api;
  const book = { kind: 'kuran', toc: [{ index: 113, title: 'Felak', page: 604 }, { index: 114, title: 'Nâs', page: 604 }] };
  const reader = { book, currentPage: 604, sure: 113, currentAyah: 3 };
  const node = { closest: () => ({ dataset: { sure: '114', ayah: '2', versePage: '604' } }) };
  assert.deepEqual({ ...position(reader, node) }, { sure: 114, ayet: 2, page: 604, label: 'Nâs Suresi · 2. ayet' });
});

test('Arama Türkçe harfleri ve harekeleri esnek eşler, görünmeyen metni ve başka meali getirmez', () => {
  const { matches } = setup().api;
  const chapter = { index: 2, ayat: [
    { n: 1, page: 2, ar: 'كِتَابٌ', meal: 'Kitap', translations: { alternate: { meal: 'Öğüt' } } }
  ] };
  assert.equal(matches(chapter, 'kitap', 'arapca').length, 0);
  assert.equal(matches(chapter, 'كتاب', 'meal').length, 0);
  assert.equal(matches(chapter, 'kitap', 'meal', 'alternate').length, 0);
  assert.equal(matches(chapter, 'OGUT', 'ikisi', 'alternate')[0].text, 'Öğüt');
  assert.deepEqual({ ...matches(chapter, 'كتاب', 'ikisi')[0].position }, { sure: 2, ayet: 1, page: 2 });
  const section = { index: 14, blocks: [{ text: 'Başlık' }, { translation: 'Münâcat', transliteration: 'Okunuş' }] };
  assert.deepEqual({ ...matches(section, 'munacat')[0].position }, { page: 14, step: 2 });
  assert.equal(matches(section, 'OKUNUS').length, 1);
});

test('Giriş izni olmayan kişi kayıt yazamaz veya silemez, düzenleme ve silme yalnız açık kitabı etkiler', () => {
  const env = setup();
  const book = { slug: 'sozler' };
  const marks = env.api.marks(() => book, assert.fail);
  const item = { type: 'note', text: 'Alıntı', position: { page: 17 }, note: 'İlk not' };
  env.allowed = false;
  assert.equal(marks.save(item), null);
  assert.equal(env.storage.has(env.api.MARKS), false);
  env.allowed = true;
  const saved = marks.save(item);
  env.advance(1);
  const changed = marks.save({ ...saved, note: 'Yeni not' });
  assert.ok(changed.at > saved.at);
  assert.equal(marks.items().length, 1);
  book.slug = 'lemalar';
  assert.equal(marks.items().length, 0);
  const other = marks.save({ ...item, type: 'bookmark' });
  env.allowed = false;
  assert.equal(marks.remove(other.id), false);
  assert.equal(marks.items().length, 1);
  env.allowed = true;
  assert.equal(marks.remove(other.id), true);
  assert.equal(marks.items().length, 0);
  book.slug = 'sozler';
  assert.equal(marks.items()[0].note, 'Yeni not');
});

test('Bozuk işaretler okuyucuyu durdurmaz, UTF-8 boyutu ve cihaz kotası aşılınca eski kayıtlar korunur', () => {
  const env = setup();
  const messages = [];
  const marks = env.api.marks(() => ({ slug: 'lemalar' }), value => messages.push(value));
  env.storage.set(env.api.MARKS, '{bozuk');
  assert.equal(marks.items().length, 0);
  const saved = marks.save({ type: 'highlight', text: 'Hasta', position: { page: 242 } });
  const before = env.storage.get(env.api.MARKS);
  assert.equal(marks.save({ ...saved, text: 'ş'.repeat(256 * 1024) }), null);
  assert.equal(env.storage.get(env.api.MARKS), before);
  env.full = true;
  assert.equal(marks.remove(saved.id), false);
  assert.equal(env.storage.get(env.api.MARKS), before);
  assert.equal(messages.length, 2);
});

test('Risale aramasında hâşiye ayrı açılır, işaretin iki yanındaki sözler birlikte aranabilir', () => {
  const { matches } = setup().api;
  const section = {
    index: 59, blocks: [{ t: 'p', text: 'Bir metin. Açıklama. Son cümle.' }],
    risaleLayout: { 0: { notes: [{ start: 11, end: 20, label: '3', text: 'Açıklama.' }] } }
  };
  const note = matches(section, 'açıklama');
  assert.equal(note.length, 1);
  assert.deepEqual({ ...note[0].position }, { page: 59, step: 1, footnote: '3' });
  const [main] = matches(section, 'metin. son');
  assert.equal(main.text, 'Bir metin. Son cümle.');
  assert.equal(main.position.footnote, undefined);
});

test('Cümle renkleri boşlukları, metni ve seçimin dayandığı karakter sırasını değiştirmez', () => {
  const { prepareColors } = setup().api;
  const data = 'Bir cümle.  "Âferin, bârekellah" dedi. İşte hikmet budur. Öteki adam bir sanatkârdır. Sonra "On altın verilsin." irade etti. Son.';
  const paragraph = { dataset: {}, matches: () => false, childNodes: [{ nodeType: 3, data, replaceWith(fragment) { paragraph.childNodes = fragment.children; } }] };
  const root = { querySelectorAll: () => [paragraph] };
  prepareColors(root);
  const parts = paragraph.childNodes;
  assert.equal(parts.map(node => node.textContent).join(''), data);
  assert.deepEqual(parts.map(node => node.className), [0, 1, 2, 3, 4, 5].map(i => 'book-sentence-' + i));
  assert.equal(parts[4].textContent.trim(), 'Sonra "On altın verilsin." irade etti.');
  prepareColors(root);
  assert.equal(paragraph.childNodes, parts);
});

test('Cümlenin ortasındaki Hâşiye cümlenin rengini alır, ayrı duran Hâşiye yeni renk alır', () => {
  const { prepareColors } = setup().api;
  const wrapped = [];
  const footnote = () => ({ nodeType: 1, matches: selector => selector === '.book-footnote', replaceWith(span) { wrapped.push(span); } });
  const colors = [];
  const text = data => ({ nodeType: 3, data, replaceWith(fragment) { colors.push(...fragment.children.map(span => span.className)); } });
  const paragraph = { dataset: {}, matches: () => false, childNodes: [
    text('Evet. Hem muhal ucunda gayr-ı makul '), footnote(), text(' hülâsa-i mezhepleri hazırım. Son cümle. '), footnote(), text(' Yeni.')
  ] };
  prepareColors({ querySelectorAll: () => [paragraph] });
  assert.deepEqual(colors, ['book-sentence-0', 'book-sentence-1', 'book-sentence-1', 'book-sentence-2', 'book-sentence-4']);
  assert.deepEqual(wrapped.map(span => span.className), ['book-sentence-1', 'book-sentence-3']);
});

test('Başlık tek renk alır, Arapça satırlar ve satır içi Arapça renk sırasına girmez', () => {
  const { prepareColors } = setup().api;
  const colors = [];
  const text = data => ({ nodeType: 3, data, replaceWith(fragment) {
    colors.push(...fragment.children.map(span => span.className));
  } });
  const block = (type, ...childNodes) => ({ dataset: {}, childNodes, matches: selector => selector === type, type });
  const arabic = { nodeType: 1, textContent: 'السلام' };
  const blocks = [
    block('.library-h', text('On Birinci Söz')),
    block('.library-ar', text('السلام')),
    block('.library-ayah-ar', text('السلام')),
    block('.library-mushaf-verse', text('السلام')),
    block('.library-h', arabic),
    block('.library-p', arabic, text('Bir cümle.')),
    block('.library-ayah-meal', text('Meal.'))
  ];
  prepareColors({ querySelectorAll: selector => blocks.filter(item => selector.split(', ').includes(item.type)) });
  assert.deepEqual(colors, ['book-sentence-0', 'book-sentence-1', 'book-sentence-2']);
});
