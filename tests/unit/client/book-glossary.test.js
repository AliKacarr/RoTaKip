'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const scripts = ['book-glossary-data.js', 'book-glossary.js']
  .map(name => readFileSync(resolve(__dirname, '../../../src/client/features/articles', name), 'utf8'))
  .join('\n');

function setup() {
  class Element {
    children = [];
    handlers = {};
    append(...nodes) {
      for (const node of nodes) {
        if (typeof node === 'string') continue;
        this.children.push(node);
        node.parent = this;
      }
    }
    get childElementCount() { return this.children.length; }
    get all() { return this.children.flatMap(child => [child, ...child.all]); }
    replaceChildren() { this.children = []; }
    remove() { this.parent.children.splice(this.parent.children.indexOf(this), 1); }
    setAttribute(name, value) { this[name] = value; }
    addEventListener(type, action) { this.handlers[type] = action; }
    click() { this.handlers.click(); }
  }
  const window = {};
  const document = { createElement: () => new Element() };
  const host = new Element();
  const body = { contains: () => true };
  const copied = [];
  const shared = [];
  vm.runInNewContext(scripts, { window, document, NodeFilter: { SHOW_TEXT: 4 } });
  const glossary = window.RoTaKipBookGlossary.create({
    host, body, copy: text => copied.push(text), share: text => shared.push(text)
  });
  return {
    glossary, window, document, host, body, copied, shared,
    find: label => host.all.find(node => node.className === 'book-glossary-' + label || node.title === label)
  };
}

test('Hızlı lügat, kopyala ve paylaş için seçili sözcüğün madde başını ve anlamını kullanır', () => {
  const { glossary, host, find, copied, shared } = setup();
  assert.equal(glossary.lookup('“Elemin,”', { silent: true }), true);
  assert.equal(find('title').textContent, 'elem');
  assert.equal(find('script').textContent, 'ألم');
  assert.equal(find('meaning').textContent, 'Acı, dert, kaygı.');
  find('Lügat işlemleri').click();
  assert.equal(find('menu').hidden, false);
  find('Kopyala').click();
  assert.equal(find('menu').hidden, true);
  find('Lügat işlemleri').click();
  find('Paylaş').click();
  assert.deepEqual(copied, ['elem\nألم\nAcı, dert, kaygı.']);
  assert.deepEqual(shared, copied);
  glossary.lookup('MÜNÂCÂTLARINDA');
  assert.equal(host.childElementCount, 1);
  assert.equal(find('title').textContent, 'münacat');
  assert.equal(find('script').textContent, 'مناجات');
  find('Lügati kapat').click();
  assert.equal(glossary.isOpen(), false);
  assert.equal(host.childElementCount, 0);
});

test('Hızlı lügat yalnız anlamı bilinen kelimeleri işaretler ve metni aynen korur', () => {
  const { glossary, document } = setup();
  const data = 'Ey elemden, element! الْحَمْدُ ve münâcât.';
  const block = { dataset: {} };
  const root = { querySelectorAll: () => [block] };
  let parts;
  document.createDocumentFragment = () => {
    parts = [];
    return { append: (...items) => parts.push(...items) };
  };
  document.createTreeWalker = () => {
    let done = false;
    return { nextNode: () => !done && (done = true), currentNode: { data, replaceWith() {} } };
  };
  glossary.decorate(root, true);
  assert.equal(parts.map(item => item.textContent ?? item).join(''), data);
  assert.deepEqual(parts.filter(item => item.className === 'book-word').map(item => item.textContent),
    ['elemden', 'الْحَمْدُ', 'münâcât']);
  const first = parts;
  glossary.decorate(root, true);
  assert.equal(parts, first);
});

test('Lügat, ekleri ve harekeleri ayırır, yazımı belirsiz veya bulunmayan sözcüklerde sessiz kalabilir', () => {
  const { glossary, find } = setup();
  for (const [input, title] of [
    ['elemden', 'elem'], ['elemli', 'elem'], ['kitabında', 'kitap'], ['Kur’ân’ın', 'Kur’ân'],
    ['Lem’a', 'lem’a'], ['الْحَمْدُ', 'hamd'], ['ٱللَّهِ', 'Allah'], ['kalbin', 'kalp'],
    ['âdet', 'âdet'], ['adet', 'adet'], ['i’caz', 'i’caz'], ['icaz', 'icaz']
  ]) {
    assert.equal(glossary.lookup(input), true, input);
    assert.equal(find('title').textContent, title);
  }
  for (const value of ['element', 'عالم', 'yakın', 'süre', 'yabancı sözcük']) {
    assert.equal(glossary.lookup(value, { silent: true }), false, value);
    assert.equal(glossary.isOpen(), false);
  }
});

test('Bulunamayan kelimede yerel arama ve kullanıcının açabileceği sözlük bağlantısı sunulur', () => {
  const { glossary, find } = setup();
  assert.equal(glossary.lookup('orantı'), false);
  assert.equal(glossary.isOpen(), true);
  assert.match(find('meaning').textContent, /bulunamadı/);
  assert.equal(find('external').href, 'https://sozluk.gov.tr/?ara=orant%C4%B1');
  const input = find('field');
  input.value = 'münac';
  input.handlers.input();
  find('suggestion').click();
  assert.equal(find('title').textContent, 'münacat');
  assert.equal(find('field'), undefined);
});

test('Vurguyla bölünmüş sözcüğe dokunma tam sözcüğü alır, satır boşluğunu ve okuyucu dışını yok sayar', () => {
  const { document, glossary, body } = setup();
  const block = { textContent: 'Ey elemden', closest: () => null };
  const node = { nodeType: 3, data: 'den', length: 3, parentElement: { closest: () => block } };
  const range = {
    startContainer: node,
    startOffset: 1,
    setStart() {}, setEnd() {}, selectNodeContents() {},
    getBoundingClientRect: () => ({ left: 40, right: 50, top: 0, bottom: 20 }),
    toString: () => 'Ey elemd'
  };
  const event = { clientX: 46, clientY: 15 };
  document.createRange = () => range;
  document.caretPositionFromPoint = () => ({ offsetNode: node, offset: 1 });
  assert.equal(glossary.wordAt(event), 'elemden');
  delete document.caretPositionFromPoint;
  document.caretRangeFromPoint = () => range;
  assert.equal(glossary.wordAt(event), 'elemden');
  assert.equal(glossary.wordAt({ ...event, clientX: 70 }), '');
  body.contains = () => false;
  assert.equal(glossary.wordAt(event), '');
});

test('Kısa lügatteki tüm başlıkların açıklaması ve Arap harfli yazımı var', () => {
  const { window, glossary, find } = setup();
  const words = new Set();
  for (const row of window.RoTaKipBookGlossaryData.split(/\r?\n/)) {
    const [word, script, definition] = row.split('|');
    assert.equal(words.has(word), false, word);
    words.add(word);
    assert.match(script, /\p{Script=Arabic}/u);
    assert.ok(definition);
    assert.equal(glossary.lookup(word), true, word);
    assert.equal(find('title').textContent, word);
  }
});
