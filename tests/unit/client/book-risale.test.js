'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { buildParagraphs } = require('../../../scripts/build-risale-paragraphs');

function createElement(tag) {
  const node = {
    tag, dataset: {}, children: [], style: { setProperty() {} },
    classList: { add() {} },
    setAttribute(key, value) { this[key] = value; },
    append(child) { this.children.push(child); },
    appendChild(child) { this.append(child); },
    get textContent() { return this.children.map(item => typeof item === 'string' ? item : item.textContent).join(''); },
    set textContent(value) { this.children = [value]; }
  };
  return node;
}

const browser = { window: { RoTaKipRisaleParagraphs: {} }, document: { createElement }, getComputedStyle: () => ({ getPropertyValue: () => '' }) };
vm.runInNewContext(readFileSync(resolve(__dirname, '../../../src/client/features/articles/book-risale.js'), 'utf8'), browser);
const renderer = browser.window.RoTaKipBookRisale;
const append = (parent, text) => parent.append(text);

test('Satır içi hâşiye işareti eski metin konumlarını kaydırmaz, alıntıda açıklama atlanır', () => {
  const block = { t: 'p', text: 'Bir metin. Açıklama. Son cümle.' };
  const layout = {
    notes: [{ start: 11, end: 20, text: 'Açıklama.', label: '1' }],
    lines: [{ at: 21, kind: 'p' }], styles: [{ start: 0, end: 3, kind: 'bold' }]
  };
  const node = renderer.render(block, layout, append);
  assert.equal(node.textContent, block.text);
  assert.equal(node.children.length, 2);
  assert.equal(node.children[0].children[0].tag, 'strong');
  const button = node.children[0].children.find(item => item.tag === 'button');
  assert.equal(button.dataset.footnote, '1');
  assert.equal(button['aria-label'], 'Hâşiyeyi aç');
  assert.equal(button.textContent, '');
  assert.equal(button['aria-haspopup'], 'dialog');
  const parts = renderer.selectionParts(node, 4, block.text.slice(4));
  assert.deepEqual(Array.from(parts, part => ({ ...part })), [
    { start: 4, value: 'metin. ' }, { start: 20, value: ' Son cümle.' }
  ]);
  assert.equal(renderer.selectionParts(node, 12, 'çıklama').length, 0);
});

test('Fihrist sayfa numarası yalnızca başlık + numara kalıbında başlığa taşınır', () => {
  const ref = (previous, block) => renderer.pageRefLength(previous, block);
  const heading = { t: 'h', text: 'OTUZBİRİNCİ SÖZ:' };
  assert.equal(ref(heading, { t: 'ar', text: '616 سُبْحَانَ' }), 3);
  assert.equal(ref(heading, { t: 'p', text: '6 Hazret-i Yunus' }), 1);
  assert.equal(ref({ t: 'p', text: 'Birinci Mebhas:' }, { t: 'ar', text: '288 اِنَّمَا' }), 3);
  // Sıra numarası, tarih ve düz cümle devamı yerinde kalır.
  assert.equal(ref({ t: 'p', text: 'Mesela:' }, { t: 'ar', text: '1- لَا حَوْلَ' }), 0);
  assert.equal(ref({ t: 'p', text: 'değiştirilmez.' }, { t: 'ar', text: '5 مَنْ اٰمَنَ' }), 0);
  assert.equal(ref({ t: 'p', text: '(5 Şubat' }, { t: 'ar', text: '1934) بِاسْمِهٖ' }), 0);
  assert.equal(ref({ t: 'p', text: 'Şöyle ki:' }, { t: 'p', text: '3 kişi geldi' }), 0);
  assert.equal(ref(undefined, { t: 'ar', text: '616 سُبْحَانَ' }), 0);
});

test('Ek açıklama blok sonuna bağlanır, panelde kaynağı belirtilir ve metin olarak çizilir', () => {
  const text = 'Bir başlık';
  const note = { start: text.length, end: text.length, text: 'Bir <örnek>', label: '4', credit: 'Kaynak' };
  const node = renderer.render({ t: 'h', text }, { notes: [note] }, append);
  assert.equal(node.textContent, text);
  const button = node.children[0].children.at(-1);
  button.closest = () => ({ dataset: { page: '82' } });
  let sheet;
  const library = {
    reader: { book: { title: 'Kitap' } }, settings: { latin: 20 },
    readerSection: { style: { getPropertyValue() {} } },
    closeSettings() {}, openLibrarySheet(options) { sheet = options; }
  };
  renderer.open(library, button, append);
  assert.equal(sheet.title, 'HAŞİYE');
  assert.equal(sheet.subtitle, 'Kaynak');
  assert.equal(sheet.placement, 'top');
  assert.equal(sheet.content.textContent, note.text);
});

test('Hâşiye üst panelinde numara ve kitap künyesi yoktur, yalnızca kaynak paragrafları ayrılır', () => {
  const block = { t: 'p', text: 'İlk cümle. Yoksa başka bir şey. İkinci paragraf.' };
  const noteParagraphs = new Map([[block.text, [block.text.indexOf('İkinci')]]]);
  vm.runInNewContext(buildParagraphs([{ review: [], noteParagraphs }]), browser);
  const notes = [{ start: 0, end: block.text.length, text: block.text, label: '1' }];
  const node = renderer.render(block, { notes }, append);
  const button = node.children[0].children[0];
  let panel;
  renderer.open({
    settings: { latin: 20 }, closeSettings() {}, openLibrarySheet(options) { panel = options; }
  }, button, append);
  assert.equal(panel.title, 'HAŞİYE');
  assert.equal(panel.subtitle, undefined);
  assert.equal(panel.backdropClassName, 'book-footnote-backdrop');
  assert.deepEqual(panel.content.children.map(child => child.textContent), ['İlk cümle. Yoksa başka bir şey.', 'İkinci paragraf.']);
});

test('Devam bloğunda düğme tekrarlanmaz, sonraki satır Arapça yönünde kalır', () => {
  const block = { t: 'p', text: 'Son. سلام' };
  const node = renderer.render(block, {
    notes: [{ start: 0, end: 4 }], lines: [{ at: 5, kind: 'ar' }]
  }, append);
  assert.equal(node.textContent, block.text);
  assert.ok(!node.children[0].children.some(child => child.tag === 'button'));
  assert.equal(node.children[1].dir, 'rtl');
  assert.equal(node.children[1].lang, 'ar');
});
