'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const vm = require('node:vm');

const source = readFileSync(resolve(__dirname, '../../../src/client/features/articles/book-drawer.js'), 'utf8');

function setup(book, position, records = []) {
  const navigations = [];
  const rendered = [];
  const copied = [];
  class Element {
    children = [];
    attributes = {};
    dataset = {};
    style = { setProperty(key, value) { this[key] = value; } };
    textContent = '';
    setAttribute(key, value) { this.attributes[key] = value; }
    addEventListener() {}
    append(...nodes) {
      for (const node of nodes) {
        node.parent = this;
        this.children.push(node);
      }
    }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    get isConnected() { return Boolean(this.parent); }
    remove() { this.parent.children = this.parent.children.filter(node => node !== this); this.parent = null; }
    get childElementCount() { return this.children.length; }
    get firstElementChild() { return this.children[0]; }
    get all() { return this.children.flatMap(child => [child, ...child.all]); }
    get text() { return this.textContent + this.children.map(child => child.text).join(''); }
    querySelector(selector) {
      if (selector === '[aria-current]') return this.all.find(node => node.attributes['aria-current']);
      return this.all.find(node => node.className?.includes('book-drawer-link') && node.dataset.context === undefined);
    }
    click() { this.onclick(); }
    focus() {}
  }
  const host = new Element();
  const document = { createElement: () => new Element() };
  const window = {};
  vm.runInNewContext(source, { window, document });
  const drawer = window.RoTaKipBookDrawer.create({
    host, book: () => book, position: () => position, mushafPageCount: 604,
    closeDrawer: () => drawer.close(),
    closeBook: () => {
      drawer.close();
      navigations.push('close');
    },
    go: target => navigations.push({ ...target }),
    items: () => records,
    collections: {
      reset() {},
      render(list, query) {
        rendered.push(query);
        list.append(document.createElement());
      }
    },
    copy: text => copied.push(text),
    save: item => Object.assign(records.find(row => row.id === item.id), item),
    remove: id => records.splice(records.findIndex(row => row.id === id), 1).length === 1
  });
  function find(name) { return host.all.find(el => el.className === 'book-drawer-' + name); }
  function search(text, submit = false) {
    const form = find('search');
    const input = form.children[1];
    input.value = text;
    input.oninput();
    if (submit) form.onsubmit({ preventDefault() {} });
  }
  drawer.open();
  return { host, drawer, find, search, navigations, copied, rendered };
}

test('Kitabı Kapat tüm sekmelerde liste dışında kalır, üstteki çarpı yalnız paneli kapatır', () => {
  const { drawer, find, search, navigations } = setup({ title: 'Sözler', unit: 'sayfa' }, { page: 1 });
  const exit = find('exit');
  assert.equal(exit.text, 'Kitabı Kapat');
  assert.equal(exit.type, 'button');
  assert.equal(exit.firstElementChild.attributes['aria-hidden'], 'true');
  for (const tab of find('tabs').children) {
    tab.click();
    search('deneme');
    assert.equal(find('panel').children.at(-1), exit);
    assert.ok(!find('content').all.includes(exit));
  }
  find('close').click();
  assert.deepEqual(navigations, []);
  drawer.open();
  find('exit').click();
  assert.equal(drawer.isOpen(), false);
  assert.deepEqual(navigations, ['close']);
});

test('Fihrist aynı sayfadaki alt başlığı seçer, aramada bağlamı gösterir ve doğrudan sonuca gider', () => {
  const book = {
    title: 'Lemalar', unit: 'sayfa', firstPage: 4, lastPage: 498,
    toc: [
      { title: 'Yirmi Beşinci Lem’a', page: 238, level: 1 },
      { title: 'Dördüncü Deva', page: 241, level: 2 },
      { title: 'Beşinci Deva', page: 241, level: 2 }
    ]
  };
  const { host, drawer, find, search, navigations } = setup(book, { label: 'Yirmi Beşinci Lem’a · Dördüncü Deva', page: 241 });
  assert.equal(drawer.isOpen(), true);
  assert.equal(host.querySelector('[aria-current]').text, 'Dördüncü Deva');
  assert.equal(find('children').hidden, false);
  find('toggle').click();
  assert.equal(find('children').hidden, true);
  search('BESINCI DEVA', true);
  assert.equal(find('list').text, 'Yirmi Beşinci Lem’aBeşinci Deva');
  assert.equal(find('children').hidden, false);
  search("lem'a");
  assert.match(find('list').text, /Dördüncü/);
  search('3', true);
  search('499', true);
  search('350', true);
  assert.deepEqual(navigations, [{ page: 241 }, { page: 350 }]);
  find('close').click();
  assert.equal(drawer.isOpen(), false);
});

test('Kademeli fihrist (Söz › Mebhas › Nokta) iç içe açılır, aramada üst başlıklar bağlam olur', () => {
  const book = {
    title: 'Sözler', unit: 'sayfa', firstPage: 6, lastPage: 860,
    toc: [
      { title: 'Yirmi Üçüncü Söz', page: 334, block: 0, level: 1 },
      { title: 'Birinci Mebhas', page: 334, block: 3, level: 2 },
      { title: 'Birinci Nokta', page: 334, block: 5, level: 3 },
      { title: 'İkinci Nokta', page: 335, block: 1, level: 3 },
      { title: 'İkinci Mebhas', page: 343, block: 0, level: 2 },
      { title: 'Birinci Nükte', page: 343, block: 2, level: 3 }
    ]
  };
  const { host, find, search, navigations } = setup(book, { page: 336, step: 2 });
  const lists = () => host.all.filter(el => el.className === 'book-drawer-children');
  const [root, first, second] = lists();
  assert.equal(lists().length, 3);
  assert.equal(host.querySelector('[aria-current]').text, 'İkinci Nokta');
  assert.deepEqual([root.hidden, first.hidden, second.hidden], [false, false, true]);
  assert.ok(root.children.includes(first) && root.children.includes(second));
  assert.equal(first.children[1].style['--toc-depth'], '2');
  search('nukte');
  assert.equal(find('list').text, 'Yirmi Üçüncü Sözİkinci MebhasBirinci Nükte');
  search('nukte', true);
  assert.deepEqual(navigations, [{ page: 343, step: 3 }]);
});

test('Tesbihat adımlarını birden sayar, Cevşen bölüm numarasıyla açılır', () => {
  const { host, navigations } = setup({
    title: 'Tesbihat', unit: 'vakit', firstPage: 1, lastPage: 5,
    toc: [
      { level: 1, page: 3, title: 'İkindi' },
      { level: 2, page: 3, block: 0, title: 'Başlangıç' },
      { level: 2, page: 3, block: 6, title: 'Dua' }
    ]
  }, { page: 3, step: 6 });
  host.querySelector('[aria-current]').click();
  assert.deepEqual(navigations, [{ page: 3, step: 1 }]);
  const cevsen = setup({ title: 'Cevşen', unit: 'bab', firstPage: 1, lastPage: 101 }, { page: 1 });
  cevsen.search('101', true);
  assert.deepEqual(cevsen.navigations, [{ page: 101 }]);
});

test('Aynı Mushaf sayfasındaki sureleri ayırır, cüz başlangıcını ve sayfa aralığını korur', () => {
  const { host, find, search, navigations } = setup({
    title: 'Kur’an', kind: 'kuran',
    toc: [{ index: 113, title: 'Felak', page: 604 }, { index: 114, title: 'Nâs', page: 604 }],
    juzs: [{ index: 30, sure: 78, ayet: 1 }]
  }, { sure: 113, ayet: 2, page: 604 });
  host.querySelector('[aria-current]').click();
  search('nas', true);
  search('605', true);
  search('604', true);
  search('');
  find('modes').children[1].click();
  host.querySelector('[aria-current]').click();
  assert.deepEqual(navigations, [{ sure: 113, ayet: 1 }, { sure: 114, ayet: 1 }, { page: 604 }, { sure: 78, ayet: 1 }]);
});

test('Vurgular işaretler içinde görünür, kayıtlar aranır, not düzenlenir, alıntı kopyalanır ve onayla silinir', () => {
  const position = { page: 3, label: 'Birinci Söz' };
  const items = [
    { id: 'a', type: 'bookmark', text: 'Başlangıç', position },
    { id: 'b', type: 'highlight', color: '#ffeb3b', text: 'Hikmet', position },
    { id: 'c', type: 'note', text: 'Niyet', note: 'Okunacak', position },
    { id: 'd', type: 'collection', text: 'Besmele', position }
  ];
  const { host, find, search, copied, rendered } = setup({ title: 'Sözler', unit: 'sayfa' }, position, items);
  const control = label => host.all.find(el => el.attributes['aria-label'] === label || el.textContent === label);
  find('tabs').children[1].click();
  assert.match(find('list').text, /Başlangıç.*Hikmet/);
  search('hik');
  assert.doesNotMatch(find('list').text, /Başlangıç/);
  find('tabs').children[2].click();
  control('Notu düzenle').click();
  find('actions').firstElementChild.value = 'Okundu';
  control('Kaydet').click();
  assert.equal(items[2].note, 'Okundu');
  control('Kopyala').click();
  assert.equal(copied[0], 'Niyet\n\nOkundu\n\nSözler · Birinci Söz · s. 3');
  control('Sil').click();
  assert.equal(items.length, 4);
  control('Kaydı sil').click();
  assert.equal(items.length, 3);
  assert.ok(find('empty'));
  // Toplama sekmesini kitaplar arası toplama görünümü çizer; kayıt listesi karışmaz.
  find('tabs').children[3].click();
  assert.equal(rendered.at(-1), '');
  assert.doesNotMatch(find('list').text, /Besmele/);
});
