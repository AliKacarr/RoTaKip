'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = readFileSync(resolve(__dirname, '../../../src/client/features/articles/book-selection.js'), 'utf8');

function setup(navigator = {}) {
  const marks = [];
  const flags = [];
  const items = [];
  const lookups = [];
  const collects = [];
  const messages = [];
  const toast = value => messages.push(value);
  const element = () => ({
    children: [], dataset: {}, style: { setProperty() {} }, classList: { toggle() {} },
    addEventListener(type, listener) { this[type] = listener; },
    setAttribute(key, value) { this[key] = value; },
    get firstChild() { return this.children[0]; },
    append(...children) { this.children.push(...children); },
    appendChild(child) { this.append(child); },
    replaceChildren(...children) { this.children = children; },
    matches: () => false, querySelector() {}, remove() {}, focus() {}
  });
  const host = element();
  const body = element();
  let page = '241';
  const block = {
    dataset: { block: '4' }, nodeType: 1, textContent: 'elem,  elem, dert',
    classList: { contains: () => false, add() {}, remove() {} },
    getClientRects: () => [{}], contains: () => true,
    closest: key => key === '[data-page]' ? { dataset: { page } } : block
  };
  body.contains = node => node === block;
  body.querySelectorAll = key => key.startsWith('[data-book-') ? [] : [block];
  function range() {
    return {
      commonAncestorContainer: block, startContainer: block, endContainer: block,
      intersectsNode: () => true, getBoundingClientRect: () => ({ left: 32, width: 30, top: 200, bottom: 224 }),
      selectNodeContents() { this.start = 0; this.end = block.textContent.length; },
      setStart(node, offset) { this.start = offset; this.value = node.data; },
      setEnd(node, offset) { this.end = offset; },
      toString() { return (this.value || block.textContent).slice(this.start, this.end); },
      insertNode(node) { flags.push(node); },
      surroundContents(mark) { marks.push({ mark, text: this.toString(), offset: this.start }); }
    };
  }
  const selection = {
    anchorNode: block, rangeCount: 1, isCollapsed: false,
    removeAllRanges() { this.isCollapsed = true; }
  };
  const window = {
    getSelection: () => selection, clearTimeout() {}, setTimeout: callback => callback(),
    scrollY: 0, innerWidth: 375, innerHeight: 700, addEventListener() {}
  };
  const document = {
    createElement: element, createRange: range,
    addEventListener(type, listener) { this[type] = listener; },
    createTreeWalker() {
      const nodes = (block.nodes || [block.textContent]).map(data => ({ data, length: data.length }));
      return {
        nextNode() { this.currentNode = nodes.shift(); return this.currentNode; }
      };
    }
  };
  vm.runInNewContext(source, { window, document, navigator, AbortController, NodeFilter: { SHOW_TEXT: 4 } });
  const api = {
    host, body, items: () => items, toast, lookup: word => lookups.push(word),
    findPassage: () => null, lookupPassage: () => false,
    position: () => ({ page: Number(page) }),
    save(item) {
      const update = items.find(entry => entry.id === item.id);
      if (update) return Object.assign(update, item);
      const saved = { ...item, id: String(items.length + 1) };
      items.push(saved);
      return saved;
    },
    remove(id) { items.splice(items.findIndex(entry => entry.id === id), 1); return true; },
    openCollect: (quote, existing) => collects.push({ quote, existing })
  };
  const selectionTools = window.RoTaKipBookSelection;
  const tools = selectionTools.create(api);
  tools.attach();
  const bar = host.firstChild;
  function click(label) {
    const controls = bar.children.flatMap(node => [node, ...node.children]);
    controls.find(node => node['aria-label'] === label).click();
  }
  function select(startOffset, endOffset) {
    selection.isCollapsed = false;
    selection.getRangeAt = () => ({ ...range(), startOffset, endOffset });
    document.selectionchange();
  }
  return { ...selectionTools, toast, messages, api, bar, tools, items, marks, flags, lookups, collects,
    select, click, block, setPage: value => { page = value; } };
}

test('vurgu yalnızca seçilen sayfadaki ikinci eşleşmeye uygulanır ve değişmiş metne taşınmaz', () => {
  const { select, click, marks, lookups, items, tools, setPage, block } = setup();
  select(5, 11);
  assert.deepEqual(lookups, ['elem']);
  click('Vurgula');
  assert.equal(marks[0].offset, 7);
  assert.equal(marks[0].text, 'elem');
  click('Yeşil');
  click('Altını çiz');
  click('Kalın');
  click('İtalik');
  assert.equal(items.length, 1);
  assert.equal(items[0].color, '#4caf50');
  assert.equal(items[0].bold && items[0].italic, true);
  assert.equal(marks.at(-1).mark.dataset.mode, 'underline');
  marks.length = 0;
  setPage('242');
  tools.decorate();
  assert.equal(marks.length, 0);
  setPage('241');
  tools.decorate();
  assert.equal(marks.length, 1);
  block.textContent = 'elem,  gece, dert';
  tools.decorate();
  assert.equal(marks.length, 1);
  click('Sil');
  assert.equal(items.length, 0);
  assert.equal(tools.isOpen(), false);
  tools.detach();
});

test('Arapça ibarede basılı tutmak ibarenin anlamını açar, tek kelimeyi ayrıca aramaz', () => {
  const { api, block, select, click, lookups, messages } = setup();
  const opened = [];
  api.book = () => ({ kind: 'risale' });
  api.findPassage = () => 'ibare';
  api.lookupPassage = passage => Boolean(opened.push(passage));
  block.textContent = 'الْعَالَمٖينَ';
  select(0, block.textContent.length);
  assert.deepEqual([opened, lookups], [['ibare'], []]);
  // Birden çok kelime seçiliyken düğme de ibareyi açar.
  block.textContent = 'رَبِّ الْعَالَمٖينَ';
  select(0, block.textContent.length);
  click('Tümü');
  click('Hızlı lügat');
  assert.equal(opened.length, 3);
  assert.deepEqual([lookups, messages], [[], []]);
});

test('Risale seçiminde tamlama tek madde olarak aranır, normal cümleler ve diğer kitaplar etkilenmez', () => {
  const { api, block, select, click, lookups } = setup();
  block.textContent = '“Sâni’-i Hakîm’in”';
  select(0, block.textContent.length);
  assert.deepEqual(lookups, []);
  api.book = () => ({ kind: 'risale' });
  select(0, block.textContent.length);
  click('Tümü');
  click('Hızlı lügat');
  assert.deepEqual(lookups, ['Sâni’-i Hakîm’in', 'Sâni’-i Hakîm’in']);
  block.textContent = 'başka bir kelime';
  select(0, block.textContent.length);
  assert.equal(lookups.length, 2);
});

test('cümle renklendirmesi metni parçalasa da vurgu aynı alıntıyı kapsar', () => {
  const { block, select, click, marks } = setup();
  block.nodes = ['elem,  e', 'lem, ', 'dert'];
  select(7, 15);
  click('Vurgula');
  assert.deepEqual(marks.map(entry => entry.text), ['e', 'lem, ', 'de']);
});

test('Arapça vurgu Mushaf ve çift görünümde aynı ayette kalır, mealler birbirine karışmaz', () => {
  const { block, select, click, tools, marks } = setup();
  const verse = { dataset: { sure: '2', ayah: '1' } };
  let view = 'library-mushaf-verse';
  let translation = 'bir';
  block.classList.contains = name => name === view;
  block.closest = selector => {
    if (selector === '[data-block]') return null;
    if (selector === '[data-sure]') return verse;
    if (selector === '.library-reader') return { querySelector: () => ({ value: translation }) };
    return block;
  };
  block.textContent = 'الم\u00a0﴿١﴾';
  select(0, block.textContent.length);
  click('Vurgula');
  view = 'library-ayah-ar';
  block.textContent = 'الم ﴿١﴾';
  tools.decorate();
  assert.equal(marks.length, 2);
  verse.dataset.sure = '3';
  tools.decorate();
  assert.equal(marks.length, 2);
  view = 'library-ayah-meal';
  block.textContent = '1. Elif Lâm Mîm';
  select(3, block.textContent.length);
  click('Vurgula');
  assert.equal(marks.length, 3);
  translation = 'iki';
  tools.decorate();
  assert.equal(marks.length, 3);
});

test('not, işaret ve toplama kaydı aynı alıntıda birbirinden bağımsız kalır', () => {
  const { select, click, items, marks, lookups, bar, collects, tools } = setup();
  select(7, 17);
  click('Not');
  bar.firstChild.value = '  Okuma notum  ';
  click('Kaydet');
  assert.equal(marks[0].mark.dataset.mode, 'note');
  assert.equal(items[0].note, 'Okuma notum');
  select(7, 17);
  click('İşaretle');
  select(7, 17);
  click('Tümü');
  click('Toplama');
  // Toplama doğrudan kaydetmez: toplama seçme paneli açılır.
  assert.deepEqual(items.map(item => item.type), ['note', 'bookmark']);
  assert.ok(items.every(item => item.text === 'elem, dert' && item.position.page === 241));
  assert.equal(collects.length, 1);
  assert.equal(collects[0].quote.text, 'elem, dert');
  assert.equal(collects[0].quote.position.page, 241);
  assert.equal(collects[0].existing, undefined);
  assert.equal(tools.isOpen(), false);
  assert.deepEqual(lookups, []);
});

test('işaretlenen alıntının satırına bayrak konur, aynı alıntıda işaret kaldırılabilir', () => {
  const { select, click, items, flags, tools, bar } = setup();
  select(7, 17);
  click('İşaretle');
  assert.equal(items.length, 1);
  assert.equal(flags.length, 1);
  assert.equal(flags[0].dataset.bookFlag, items[0].id);
  select(7, 17);
  click('İşareti kaldır');
  assert.equal(items.length, 0);
  assert.equal(tools.isOpen(), false);
  assert.equal(bar.hidden, true);
});

test('Toplama\'ya eklenen parçanın satırına toplama bayrağı konur ve dokununca panel açılır', () => {
  const { select, click, items, flags, collects, tools } = setup();
  select(7, 17);
  click('İşaretle');
  items.push({ id: 'c1', type: 'collection', collections: ['k'], text: 'elem, dert', position: { page: 241 }, parts: items[0].parts });
  tools.decorate();
  const collected = flags.filter(flag => flag['aria-label'] === 'Toplama');
  assert.equal(collected.length, 1);
  assert.equal(collected[0].dataset.bookFlag, 'c1');
  select(7, 17);
  click('Tümü');
  click('Toplama');
  assert.equal(collects.at(-1).existing.id, 'c1');
});

test('not eklenen alıntının satırına not bayrağı konur ve dokununca not açılır', () => {
  const { select, click, items, flags, tools } = setup();
  select(7, 17);
  click('İşaretle');
  items.push({ id: 'n1', type: 'note', note: 'Düşün', text: 'elem, dert', position: { page: 241 }, parts: items[0].parts });
  tools.decorate();
  const notes = flags.filter(flag => flag['aria-label'] === 'Not');
  assert.equal(notes.length, 1);
  assert.equal(notes[0].dataset.bookFlag, 'n1');
});

test('kaydedilemeyen vurguda metin değiştirilmez ve seçim araçları açık kalır', () => {
  const { api, select, click, marks, messages, tools } = setup();
  api.save = () => null;
  select(0, 4);
  click('Vurgula');
  assert.equal(tools.isOpen(), true);
  assert.deepEqual(marks, []);
  assert.deepEqual(messages, []);
});

test('kopyala yalnızca seçilen metni alır, iptal edilen paylaşım panoya yazmaz', async () => {
  const copied = [];
  const navigator = {
    clipboard: { writeText: async value => copied.push(value) },
    share: async () => { throw new DOMException('İptal', 'AbortError'); }
  };
  const { select, click, share, toast, messages } = setup(navigator);
  select(7, 17);
  click('Kopyala');
  await share('İptal', toast);
  assert.deepEqual(copied, ['elem, dert']);
  delete navigator.share;
  await share('Paylaş', toast);
  assert.deepEqual(copied, ['elem, dert', 'Paylaş']);
  assert.match(messages.at(-1), /kopyalandı/);
});
