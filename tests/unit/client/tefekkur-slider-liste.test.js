'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const window = {};
const context = vm.createContext({ window });
['tefekkur-core.js', 'tefekkur-kuran-progress.js', 'tefekkur-slider-liste.js'].forEach(file => {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../../src/client/features/tefekkur', file), 'utf8'), context);
});
const { describe, indexOfNumber, search } = window.RoTaKipTefekkur.sliderListe;

test('kart listesi: metnin sonundaki kaynak satırın başlığı olur', () => {
  assert.deepEqual({ ...describe({ text: 'O, Rahman’dır, Rahim’dir. (Bakara sûresi, 2/163)' }) }, { name: 'Bakara sûresi, 2/163', text: 'O, Rahman’dır, Rahim’dir.' });
  assert.deepEqual({ ...describe({ text: 'Resûlullah (s.a.v)' }) }, { name: '', text: 'Resûlullah (s.a.v)' });
  assert.deepEqual({ ...describe({ title: 'Er-Rahman', text: 'Merhamet eden.' }) }, { name: 'Er-Rahman', text: 'Merhamet eden.' });
});

test('kart listesi araması: kaynak, metin ve numara', () => {
  const items = [{ text: 'Sabredin. (Âl-i İmrân sûresi, 3/200)' }, { text: 'Şükredin. (Bakara sûresi, 2/152)' }, { image: '/a.jpg' }];
  const found = query => [...search(items, query)];
  assert.deepEqual(found(''), [0, 1, 2]);
  assert.deepEqual(found('ali imran'), [0]);
  assert.deepEqual(found('bakara şükre'), [1]);
  assert.deepEqual(found('2/152'), [1]);
  assert.deepEqual(found('3'), [2]);
  assert.deepEqual(found('zzz'), []);
});

test('numaraya git: yalnız listedeki numaralar geçerlidir', () => {
  assert.equal(indexOfNumber('1', 85), 0);
  assert.equal(indexOfNumber(' 85 ', 85), 84);
  ['0', '86', '', '-3', '1.5', 'on'].forEach(value => assert.equal(indexOfNumber(value, 85), -1));
});
