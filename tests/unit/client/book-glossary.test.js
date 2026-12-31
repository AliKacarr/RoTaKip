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
    focus() { document.activeElement = this; }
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
  const { glossary, document, host, find, copied, shared } = setup();
  assert.equal(glossary.lookup('“Elemin,”', { silent: true }), true);
  assert.equal(find('title').textContent, 'elem');
  assert.equal(find('script').textContent, 'ألم');
  assert.equal(find('meaning').textContent, 'Acı, dert, kaygı.');
  find('Lügat işlemleri').click();
  assert.equal(find('menu').hidden, false);
  find('Kopyala').click();
  assert.equal(find('menu').hidden, true);
  assert.equal(document.activeElement, find('Lügat işlemleri'));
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

test('Lügat sürüklemeyi izler, kısa veya iptal edilen çekişten sonra yerine döner', () => {
  const { glossary, host } = setup();
  glossary.lookup('elem');
  const panel = host.children[0];
  const classes = new Set(panel.className.split(' '));
  const styles = new Map();
  panel.classList = { contains: key => classes.has(key), add: key => classes.add(key), remove: key => classes.delete(key) };
  panel.style = { setProperty: (key, value) => styles.set(key, value), removeProperty: key => styles.delete(key) };
  panel.offsetHeight = 120;
  panel.setPointerCapture = id => { panel.captured = id; };
  const target = { closest: selector => selector === '.book-glossary-grip' };
  const pointer = { pointerId: 2, isPrimary: true, button: 0, clientY: 110, target };
  function drag(distance, end) {
    panel.handlers.pointerdown(pointer);
    assert.equal(panel.captured, 2);
    panel.handlers.pointermove({ ...pointer, clientY: pointer.clientY - distance });
    assert.equal(styles.get('--glossary-drag'), '-' + distance + 'px');
    panel.handlers[end]({ ...pointer, type: end });
  }
  drag(12, 'pointerup');
  assert.equal(styles.size, 0);
  drag(64, 'pointercancel');
  assert.equal(styles.size, 0);
  assert.equal(glossary.isOpen(), true);
  drag(48, 'pointerup');
  assert.equal(glossary.isOpen(), false);
  assert.equal(host.childElementCount, 0);
});

test('Kapanış animasyonu sürerken açılan yeni kelime eski panelle birlikte silinmez', async () => {
  const { glossary, host, find } = setup();
  glossary.lookup('elem');
  const first = host.children[0];
  const motion = Promise.withResolvers();
  first.getAnimations = () => [{ transitionProperty: 'transform', finished: motion.promise }];
  glossary.close();
  assert.equal(first.inert, true);
  assert.match(first.className, /is-closing/);
  assert.equal(glossary.isOpen(), false);
  glossary.lookup('münacat');
  motion.resolve();
  await motion.promise;
  assert.equal(host.childElementCount, 1);
  assert.equal(find('title').textContent, 'münacat');
});

function decorateText({ glossary, document }, data) {
  const block = { dataset: {} };
  const root = { querySelectorAll: selector => selector === '[data-glossed]' && !block.dataset.glossed ? [] : [block] };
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
  const first = parts;
  glossary.decorate(root, true);
  assert.equal(parts, first);
  return parts.filter(item => item.className === 'book-word').map(item => item.textContent);
}

test('Hızlı lügat yalnız anlamı bilinen kelimeleri işaretler ve metni aynen korur', () => {
  assert.deepEqual(decorateText(setup(), 'Ey elemden, element! الْحَمْدُ ve münâcât.'),
    ['elemden', 'الْحَمْدُ', 'münâcât']);
});

test('Risale lügati metni koruyarak en uzun terkibi tek bağlantı yapar ve bilinmeyende kelimeye döner', async () => {
  const reader = setup({
    book: () => ({ kind: 'risale' }),
    fetch: async () => Response.json({ success: true, ...buildGlossary() })
  });
  assert.equal(await reader.glossary.prepare(), true);
  const terms = ['Cenab-ı Hakk’ın', 'ehl-i imanın', 'Sâni’-i Hakîm', 'lisan‑ı\u00a0hal', 'nakl-i sahih-i kat’î'];
  assert.deepEqual(decorateText(reader, terms.join(', ') + ' ve lisan-ı bilinmeyen.'), [...terms, 'lisan']);
  const titles = ['Cenab-ı Hak', 'ehl-i iman', 'Sâni-i Hakîm', 'lisan-ı hâl', 'nakl-i sahih-i kat’î'];
  for (const [i, term] of terms.entries()) {
    assert.equal(reader.glossary.lookup(term), true, term);
    assert.equal(reader.find('title').textContent, titles[i]);
  }
  reader.find('Kopyala').click();
  assert.deepEqual(reader.copied, ['nakl-i sahih-i kat’î\nنقل صحيح قطعي\nDoğruluğu kesin kabul edilen güvenilir rivayet.']);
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
  const { glossary, find, copied, shared, window } = setup({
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
  for (const { word, script, definition, aliases = [] } of data.entries) {
    assert.match(script, /\p{Script=Arabic}/u, word);
    for (const value of [word, ...aliases]) {
      assert.equal(glossary.lookup(value), true, value);
      assert.equal(find('title').textContent, word, value);
      assert.equal(find('script').textContent, script, value);
      assert.equal(find('script').dir, 'rtl');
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
    ['cihât', 'cihât'], ['cihat', 'cihâd'], ['sânî', 'sânî'], ['sâni', 'sâni'],
    ['umumî', 'umûmî'], ['daimî', 'dâimî'], ['şuunatına', 'şuûn'], ['surenin', 'sûre'],
    ['fehim', 'fehm'], ['fehîm', 'fehîm'], ['bidat', 'bid’a'], ['bîdâd', 'bîdâd'],
    ['âlemîn', 'âlemîn'], ['âlemin', 'âlem'], ['dâhî', 'dâhî'], ['hasta', 'hasta'],
    ['عَدَاوَت', 'adâvet'], ['لسان حال', 'lisan-ı hâl'], ['حکیم', 'hakîm'], ['حاكم', 'hâkim'],
    ['mehdi', 'mehdî'], ['safi', 'sâfî'], ['ümmiler', 'ümmî'], ['hususi', 'hususî'], ['tabına', 'tab'],
    ['def’ine', 'def'], ['sâmi’lerin', 'sâmi'], ['evvelinde', 'evvel']
  ]) {
    assert.equal(glossary.lookup(word), true, word);
    assert.equal(find('title').textContent, expected, word);
  }
  for (const word of ['benim', 'beni', 'birinci', 'hakim', 'edip', 'yakın', 'süre', 'عالم', 'ملك',
    'dahi', 'ali', 'su', 'yedi', 'yediye', 'adlı', 'zira', 'amma', 'atan', 'suriye',
    'bazı', 'barla', 'hurma', 'aman', 'nemli', 'benden', 'hemen', 'kale', 'aynı', 'yarın', 'samimi']) {
    assert.equal(glossary.lookup(word, { silent: true }), false, word);
  }
  glossary.lookup('adâvet');
  assert.equal(find('script').textContent, 'عداوت');
  find('Kopyala').click();
  find('Paylaş').click();
  assert.deepEqual(copied, ['adâvet\nعداوت\nDüşmanlık.']);
  assert.deepEqual(shared, copied);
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
  assert.equal(offline.glossary.lookup('saadet-i ebediyeye'), true);
  assert.equal(offline.find('title').textContent, 'saadet-i ebediye');
  assert.equal(offline.find('script').textContent, 'سعادت ابديه');
});
