'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { buildGlossary } = require('../../../scripts/import-risale-glossary');

const scripts = ['book-glossary-data.js', 'book-glossary.js']
  .map(name => readFileSync(resolve(__dirname, '../../../src/client/features/articles', name), 'utf8'))
  .join('\n');

function setup({ book, fetch, caches } = {}) {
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
  const window = { fetch, caches };
  const document = { createElement: () => new Element() };
  const host = new Element();
  const body = { contains: () => true };
  const copied = [];
  const shared = [];
  vm.runInNewContext(scripts, { window, document, Response, NodeFilter: { SHOW_TEXT: 4 } });
  const glossary = window.RoTaKipBookGlossary.create({
    host, body, book, copy: text => copied.push(text), share: text => shared.push(text)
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

test('Risale lügati bir kez alınır, bütün başlıklar ve diğer yazımlar kendi anlamını açar', async () => {
  const data = buildGlossary();
  let calls = 0;
  let kind = 'kuran';
  const { glossary, find, copied, window } = setup({
    book: () => ({ kind }),
    fetch: async url => {
      assert.equal(url, '/api/books/glossary/risale');
      calls++;
      return Response.json({ success: true, ...data });
    }
  });
  assert.equal(glossary.prepare(), null);
  kind = 'risale';
  const ready = glossary.prepare();
  assert.equal(glossary.prepare(), ready);
  glossary.lookup('teavün');
  assert.equal(await ready, true);
  assert.equal(find('title').textContent, 'teâvün');
  assert.equal(find('source'), undefined);
  assert.equal(glossary.prepare(), null);
  assert.equal(calls, 1);
  for (const { word, definition, aliases = [] } of data.entries) {
    for (const value of [word, ...aliases]) {
      assert.equal(glossary.lookup(value), true, value);
      assert.equal(find('title').textContent, word, value);
      assert.equal(find('meaning').textContent, definition, value);
    }
  }
  for (const row of window.RoTaKipBookGlossaryData.split(/\r?\n/)) {
    const [word, script, definition] = row.split('|');
    glossary.lookup(word);
    assert.equal(find('script').textContent, script, word);
    assert.equal(find('meaning').textContent, definition, word);
  }
  for (const [word, expected] of [
    ['tesanüd', 'tesânüd'], ['RUBÛBİYETİN', 'rubûbiyet'], ['şakirdlerimden', 'şâkird'],
    ['kalbimde', 'kalp'], ['kalbî', 'kalbî'], ['hâkim', 'hâkim'], ['hakîm', 'hakîm'],
    ['mu’cizat', 'mu’cizât'], ['التَّعَاوُنُ', 'teâvün'], ['mecmuasındaki', 'mecmua'],
    ['cihât', 'cihât'], ['cihat', 'cihâd'], ['sânî', 'sânî'], ['sâni', 'sâni']
  ]) {
    assert.equal(glossary.lookup(word), true, word);
    assert.equal(find('title').textContent, expected, word);
  }
  for (const word of ['benim', 'birinci', 'hakim', 'edip', 'yakın', 'süre', 'عالم']) {
    assert.equal(glossary.lookup(word, { silent: true }), false, word);
  }
  glossary.lookup('adâvet');
  assert.equal(find('script'), undefined);
  find('Kopyala').click();
  assert.deepEqual(copied, ['adâvet\nDüşmanlık.']);
  kind = 'cevsen';
  assert.equal(glossary.lookup('teavün', { silent: true }), false);
});

test('Risale lügati gelmese de kısa sözlük çalışır, web önbelleği yeni oturumda çevrimdışı açılır', async () => {
  const saved = new Map();
  const cache = {
    async match(key) { return saved.get(key)?.clone(); },
    async put(key, response) { saved.set(key, response); }
  };
  let online = false;
  const options = {
    book: () => ({ kind: 'risale' }), caches: { open: async () => cache },
    fetch: async () => {
      if (!online) throw new TypeError('Çevrimdışı');
      return Response.json({ success: true, ...buildGlossary() });
    }
  };
  const { glossary } = setup(options);
  assert.equal(await glossary.prepare(), false);
  assert.equal(glossary.lookup('elemden'), true);
  online = true;
  assert.equal(await glossary.prepare(), true);
  online = false;
  const offline = setup(options);
  assert.equal(await offline.glossary.prepare(), true);
  assert.equal(offline.glossary.lookup('tesanütten'), true);
  assert.equal(offline.find('title').textContent, 'tesânüd');
});
