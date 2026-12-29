'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { buildGlossary } = require('../../../scripts/import-risale-glossary');

const scripts = ['book-glossary-data.js', 'book-ibare.js', 'book-glossary.js']
  .map(name => readFileSync(resolve(__dirname, '../../../src/client/features/articles', name), 'utf8'))
  .join('\n');

// İbare işaretlemesi metin düğümlerini böldüğü için küçük bir DOM: metin, öğe, parça ve TreeWalker.
class Text {
  constructor(data) { this.data = data; }
  get textContent() { return this.data; }
  splitText(offset) {
    const tail = new Text(this.data.slice(offset));
    this.data = this.data.slice(0, offset);
    tail.parentNode = this.parentNode;
    this.parentNode.childNodes.splice(this.parentNode.childNodes.indexOf(this) + 1, 0, tail);
    return tail;
  }
  replaceWith(...nodes) { this.parentNode.replaceChild(this, nodes); }
}

class Element {
  constructor(tag = 'div') {
    this.tagName = tag;
    this.childNodes = [];
    this.dataset = {};
    this.className = '';
    this.handlers = {};
  }
  adopt(nodes) {
    return nodes.flatMap(node => {
      if (node?.fragment) return this.adopt([...node.childNodes]);
      const item = typeof node === 'string' ? new Text(node) : node;
      const siblings = item.parentNode?.childNodes;
      if (siblings?.includes(item)) siblings.splice(siblings.indexOf(item), 1);
      item.parentNode = this;
      return [item];
    });
  }
  append(...nodes) { this.childNodes.push(...this.adopt(nodes)); }
  replaceChild(old, nodes) {
    const at = this.childNodes.indexOf(old);
    this.childNodes.splice(at, 1);
    old.parentNode = null;
    this.childNodes.splice(at, 0, ...this.adopt(nodes));
  }
  replaceWith(...nodes) { this.parentNode.replaceChild(this, nodes); }
  remove() { this.parentNode?.childNodes.splice(this.parentNode.childNodes.indexOf(this), 1); }
  get textContent() { return this.childNodes.map(node => node.textContent).join(''); }
  set textContent(value) { this.childNodes = []; if (value) this.append(String(value)); }
  get children() { return this.childNodes.filter(node => node instanceof Element); }
  get all() { return this.children.flatMap(child => [child, ...child.all]); }
  closest(selector) {
    const names = selector.split(',').map(item => item.trim().slice(1));
    for (let node = this; node; node = node.parentNode) {
      if (node.className?.split?.(' ').some(name => names.includes(name))) return node;
    }
    return null;
  }
  querySelectorAll(selector) {
    if (selector.includes('.library-page p')) return this.all.filter(node => node.tagName === 'p');
    if (selector === '[data-glossed]') return this.all.filter(node => node.dataset.glossed);
    return this.all.filter(node => node.closest(selector) === node);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  normalize() {
    const merged = [];
    for (const node of this.childNodes) {
      if (node instanceof Text && merged.at(-1) instanceof Text) merged.at(-1).data += node.data;
      else merged.push(node);
    }
    this.childNodes = merged;
  }
  setAttribute(name, value) { this[name] = value; }
  addEventListener(type, action) { this.handlers[type] = action; }
  contains() { return false; }
  focus() {}
  click() { this.handlers.click(); }
}

function textNodes(root) {
  return root.childNodes.flatMap(node => node instanceof Text ? [node] : textNodes(node));
}

function setup(passages) {
  const copied = [];
  const opened = [];
  const window = {};
  const document = {
    createElement: tag => new Element(tag),
    createDocumentFragment: () => {
      const fragment = new Element('#fragment');
      fragment.fragment = true;
      return fragment;
    },
    createTreeWalker(root) {
      const list = textNodes(root);
      let index = -1;
      return { nextNode() { index++; return index < list.length; }, get currentNode() { return list[index]; } };
    }
  };
  window.fetch = async () => Response.json({ success: true, ...buildGlossary(), ...(passages && { passages: passages(window) }) });
  vm.runInNewContext(scripts, { window, document, Response, NodeFilter: { SHOW_TEXT: 4 } });
  const host = new Element();
  const glossary = window.RoTaKipBookGlossary.create({
    host, book: () => ({ kind: 'risale' }), copy: text => copied.push(text), share() {},
    goTo: item => opened.push(item)
  });
  const find = label => host.all.find(node => node.className === 'book-glossary-' + label || node.title === label);
  return { window, glossary, host, find, copied, opened };
}

const PASSAGES = ({ RoTaKipBookIbare: ibare }) => ({
  contentVersion: 'p1',
  entries: [
    { key: ibare.keyOf('اَلْحَمْدُ لِلّٰهِ رَبِّ الْعَالَمٖينَ'), ref: [1, 2, 2] },
    { key: ibare.keyOf('عَسٰٓى اَنْ تَكْرَهُوا شَيْئًا وَهُوَ خَيْرٌ لَكُمْ'), ref: [2, 216, 216], partial: true },
    { key: ibare.keyOf('اِيَّاكَ نَعْبُدُ وَاِيَّاكَ نَسْتَعٖينُ اِهْدِنَا الصِّرَاطَ الْمُسْتَقٖيمَ'), ref: [1, 5, 6] },
    { key: ibare.keyOf('لَٓا اِلٰهَ اِلَّا هُوَ'), meaning: 'O’ndan başka ilah yoktur.', source: 'Kelime-i tevhid' }
  ],
  ayat: {
    '1:2': 'Hamd, âlemlerin Rabbi Allah’a mahsustur.',
    '1:5': 'Ancak sana kulluk ederiz.',
    '1:6': 'Bize doğru yolu göster.',
    '2:216': 'Hoşlanmadığınız bir şey hakkınızda hayırlı olabilir.'
  },
  sures: { 1: 'Fâtiha', 2: 'Bakara' }
});

test('ibare: iskelet harekeleri, elif ve hemze yazımlarını, çift ya ile bitişik ve ayrı yazımı birleştirir', () => {
  const { window: { RoTaKipBookIbare: ibare } } = setup();
  for (const [risale, mushaf] of [
    ['اَلْحَمْدُ لِلّٰهِ رَبِّ الْعَالَمٖينَ', 'ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَٰلَمِينَ'],
    ['يُحْيِى الْاَرْضَ بَعْدَ مَوْتِهَا', 'يُحْىِ ٱلْأَرْضَ بَعْدَ مَوْتِهَآ'],
    ['وَاَقٖيمُوا الصَّلٰوةَ', 'وَأَقِيمُوا۟ ٱلصَّلَوٰةَ'],
    ['عَسٰٓى اَنْ تَكْرَهُوا شَيْئًا', 'عَسَىٰٓ أَن تَكْرَهُوا۟ شَيْـًٔا'],
    ['لَٓا اِلٰهَ اِلَّاهُوَ', 'لَا إِلَٰهَ إِلَّا هُوَ'],
    ['يَٓا اَيُّهَا النَّاسُ اعْبُدُوا', 'يَـٰٓأَيُّهَا ٱلنَّاسُ ٱعْبُدُوا۟'],
    ['النَّبِيّٖينَ', 'ٱلنَّبِيِّـۧنَ'],
    ['وَ النَّجْمِ اِذَا هَوٰى', 'وَٱلنَّجْمِ إِذَا هَوَىٰ']
  ]) {
    assert.equal(ibare.keyOf(risale), ibare.keyOf(mushaf), risale);
  }
  assert.notEqual(ibare.keyOf('عَلِمَ'), ibare.keyOf('عَمِلَ'));
  assert.equal(ibare.keyOf('هَوٰى'), 'هوي');
  // Latin harfli ara ibare ayrı parça başlatır, ayet sonu işareti başlatmaz.
  assert.equal(ibare.runs('لَا اِلٰهَ اِلَّا هُوَ ve قُلْ هُوَ').length, 2);
  assert.equal(ibare.runs('اَلْحَمْدُ لِلّٰهِ ۝ اَلْحَمْدُ لِلّٰهِ').length, 1);
  const index = ibare.createIndex([{ key: ibare.keyOf('اَلْحَمْدُ لِلّٰهِ'), id: 'kısa' }, { key: ibare.keyOf('اَلْحَمْدُ لِلّٰهِ رَبِّ الْعَالَمٖينَ'), id: 'uzun' }]);
  const text = 'Ve اَلْحَمْدُ لِلّٰهِ رَبِّ الْعَالَمٖينَ ve اَلْحَمْدُ لِلّٰهِ رَبِّ.';
  assert.deepEqual([...ibare.segments(text, index)].map(({ start, end, entry }) => [text.slice(start, end), entry.id]),
    [['اَلْحَمْدُ لِلّٰهِ رَبِّ الْعَالَمٖينَ', 'uzun'], ['اَلْحَمْدُ لِلّٰهِ', 'kısa']]);
});

test('ibare: Risale sayfasında tanınan ibareler metni bozmadan işaretlenir, Hızlı lügat kapalıyken de dokunulabilir kalır', async () => {
  const reader = setup(PASSAGES);
  assert.equal(await reader.glossary.prepare(), true);
  const root = new Element();
  const first = new Element('p');
  const strong = new Element('strong');
  strong.append('شَيْئًا وَهُوَ');
  // İbare vurgunun içinden geçer; aradaki Türkçe metin ayrı tutulur, ibare içindeki kelimeler ayrıca renklenmez.
  first.append('Elemden sonra عَسٰٓى اَنْ تَكْرَهُوا ', strong, ' خَيْرٌ لَكُمْ ve لَٓا اِلٰهَ اِلَّاهُوَ.');
  const second = new Element('p');
  second.append('اَلْحَمْدُ لِلّٰهِ رَبِّ الْعَالَمٖينَ');
  root.append(first, second);
  const before = [first.textContent, second.textContent];
  reader.glossary.decorate(root, true);
  assert.deepEqual([first.textContent, second.textContent], before);
  const passages = root.querySelectorAll('.book-passage');
  assert.deepEqual(passages.map(node => node.textContent),
    ['عَسٰٓى اَنْ تَكْرَهُوا ', 'شَيْئًا وَهُوَ', ' خَيْرٌ لَكُمْ', 'لَٓا اِلٰهَ اِلَّاهُوَ', 'اَلْحَمْدُ لِلّٰهِ رَبِّ الْعَالَمٖينَ']);
  assert.ok(passages.every(node => node.role === 'button' && node.tabIndex === 0));
  assert.deepEqual(root.querySelectorAll('.book-word').map(node => node.textContent), ['Elemden']);
  const texts = passages.map(node => node.textContent);
  // Hızlı lügat kapanınca Türkçe kelimeler bırakılır; ibareye dokunmak anlamını yine açar.
  reader.glossary.decorate(root, false);
  assert.equal(root.querySelectorAll('.book-word').length, 0);
  const kept = root.querySelectorAll('.book-passage');
  assert.deepEqual(kept.map(node => node.textContent), texts);
  assert.deepEqual([first.textContent, second.textContent], before);
  assert.equal(reader.glossary.lookupPassage(kept.at(-1)), true);
  assert.equal(reader.find('title').textContent, 'Fâtiha Sûresi, 2. ayet');
  reader.glossary.decorate(root, true);
  assert.deepEqual(root.querySelectorAll('.book-word').map(node => node.textContent), ['Elemden']);
  assert.equal(root.querySelectorAll('.book-passage').length, 5);
});

test('ibare: Hızlı lügat kapalıyken ibare dışındaki Arapça kelimeler de dokunulabilir, Türkçe kelimeler değil', async () => {
  const reader = setup(PASSAGES);
  await reader.glossary.prepare();
  const root = new Element();
  const block = new Element('p');
  block.append('Elemden صحيفه ve لَٓا اِلٰهَ اِلَّا هُوَ');
  root.append(block);
  reader.glossary.decorate(root, false);
  assert.deepEqual(root.querySelectorAll('.book-word').map(node => node.textContent), ['صحيفه']);
  assert.equal(root.querySelectorAll('.book-passage').length, 1);
});

test('ibare: seçilen kelime içinde bulunduğu ibareyi bulur, ibareyi aşan ya da başka metin bulmaz', async () => {
  const reader = setup(PASSAGES);
  await reader.glossary.prepare();
  const root = new Element();
  const block = new Element('p');
  block.append('اَلْحَمْدُ لِلّٰهِ رَبِّ الْعَالَمٖينَ ve لَٓا اِلٰهَ اِلَّا هُوَ');
  root.append(block);
  reader.glossary.decorate(root, false);
  const [first, second] = root.querySelectorAll('.book-passage');
  second.contains = node => node === second.childNodes[0];
  const range = (text, ...nodes) => ({ startContainer: nodes.at(-1)?.childNodes[0], toString: () => text, intersectsNode: node => nodes.includes(node) });
  assert.equal(reader.glossary.findPassage(root, range('الْعَالَمٖينَ ', first)), first);
  assert.equal(reader.glossary.findPassage(root, range('اِلٰهَ', first, second)), second);
  assert.equal(reader.glossary.findPassage(root, range('الْعَالَمٖينَ ve لَٓا', first, second)), null);
  assert.equal(reader.glossary.findPassage(root, range(' ', first)), null);
  assert.equal(reader.glossary.findPassage(root, range('اِلٰهَ')), null);
});

test('ibare: paket yüklenmeden ve Hızlı lügat kapalıyken metin işaretlenmez', () => {
  const reader = setup(PASSAGES);
  const root = new Element();
  const block = new Element('p');
  block.append('Elemden اَلْحَمْدُ لِلّٰهِ رَبِّ الْعَالَمٖينَ');
  root.append(block);
  reader.glossary.decorate(root, true);
  assert.ok(root.querySelectorAll('.book-word').length > 0);
  reader.glossary.decorate(root, false);
  assert.equal(root.querySelectorAll('.book-passage').length + root.querySelectorAll('.book-word').length, 0);
  assert.equal(root.querySelectorAll('[data-glossed]').length, 0);
});

test('ibare paneli: ayet parçasında sure, ayet ve meal; ayeti açar; elle yazılan ibarede açıklama', async () => {
  const reader = setup(PASSAGES);
  await reader.glossary.prepare();
  const root = new Element();
  const block = new Element('p');
  block.append('عَسٰٓى اَنْ تَكْرَهُوا شَيْئًا وَهُوَ خَيْرٌ لَكُمْ ve اِيَّاكَ نَعْبُدُ وَاِيَّاكَ نَسْتَعٖينُ اِهْدِنَا الصِّرَاطَ الْمُسْتَقٖيمَ ve لَٓا اِلٰهَ اِلَّا هُوَ');
  root.append(block);
  reader.glossary.decorate(root, true);
  const [partial, range, own] = root.querySelectorAll('.book-passage');
  assert.equal(reader.glossary.lookupPassage(partial), true);
  assert.equal(reader.find('title').textContent, 'Bakara Sûresi, 216. ayet');
  assert.equal(reader.find('passage').textContent, 'عَسٰٓى اَنْ تَكْرَهُوا شَيْئًا وَهُوَ خَيْرٌ لَكُمْ');
  assert.equal(reader.find('passage').dir, 'rtl');
  assert.match(reader.find('note').textContent, /Ayetin bir kısmı/);
  assert.equal(reader.find('meaning').textContent, 'Hoşlanmadığınız bir şey hakkınızda hayırlı olabilir.');
  reader.find('Kopyala').click();
  assert.deepEqual(reader.copied, ['عَسٰٓى اَنْ تَكْرَهُوا شَيْئًا وَهُوَ خَيْرٌ لَكُمْ\nBakara Sûresi, 216. ayet\nHoşlanmadığınız bir şey hakkınızda hayırlı olabilir.']);
  reader.find('open').click();
  assert.deepEqual(JSON.parse(JSON.stringify(reader.opened)), [{ slug: 'kuran-i-kerim', position: { sure: 2, ayet: 216 } }]);
  assert.equal(reader.glossary.lookupPassage(range), true);
  assert.equal(reader.find('title').textContent, 'Fâtiha Sûresi, 5-6. ayetler');
  assert.equal(reader.find('meaning').textContent, '5. Ancak sana kulluk ederiz.\n6. Bize doğru yolu göster.');
  assert.equal(reader.find('note'), undefined);
  assert.equal(reader.find('open').textContent, 'Ayetleri Kur’an’da aç');
  assert.equal(reader.glossary.lookupPassage(own), true);
  assert.equal(reader.find('title').textContent, 'Kelime-i tevhid');
  assert.equal(reader.find('meaning').textContent, 'O’ndan başka ilah yoktur.');
  assert.equal(reader.find('open'), undefined);
  assert.equal(reader.host.children.length, 1);
  assert.equal(reader.glossary.lookupPassage(new Element()), false);
});

test('ibare: bozuk ibare paketi yok sayılır, lügat yine çalışır', async () => {
  const reader = setup(() => ({ contentVersion: 'p1', entries: [{ key: 'لله', ref: [1, 9, 9] }], ayat: {}, sures: {} }));
  assert.equal(await reader.glossary.prepare(), true);
  const root = new Element();
  const block = new Element('p');
  block.append('Teâvün ve اَلْحَمْدُ لِلّٰهِ');
  root.append(block);
  reader.glossary.decorate(root, true);
  assert.equal(root.querySelectorAll('.book-passage').length, 0);
  assert.ok(root.querySelectorAll('.book-word').length > 0);
});
