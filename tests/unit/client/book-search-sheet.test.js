'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = readFileSync(resolve(__dirname, '../../../src/client/features/articles/book-search-sheet.js'), 'utf8');
const window = {};
vm.runInNewContext(source, { window });
const { settle, addToHistory } = window.RoTaKipBookSearchSheet;

test('arama paneli bırakıldığı boya en yakın yere oturur', () => {
  const viewport = 800; // yarım 440, tam 776
  assert.equal(settle({ height: 470, velocity: 0, from: 'half', viewport }), 'half');
  assert.equal(settle({ height: 640, velocity: 0, from: 'half', viewport }), 'full');
  assert.equal(settle({ height: 200, velocity: 0, from: 'half', viewport }), 'close');
});

test('arama paneli hızla atılınca yönüne göre büyür, küçülür ya da kapanır', () => {
  const viewport = 800;
  assert.equal(settle({ height: 450, velocity: -1, from: 'half', viewport }), 'full');
  assert.equal(settle({ height: 700, velocity: 1, from: 'full', viewport }), 'half');
  assert.equal(settle({ height: 400, velocity: 1, from: 'half', viewport }), 'close');
});

test('son aramalar: tekrar edilen arama en üste taşınır, liste 20 ile sınırlıdır', () => {
  assert.deepEqual([...addToHistory(['iman', 'Kabir'], 'kabir')], ['kabir', 'iman']);
  const many = Array.from({ length: 25 }, (_, index) => `arama ${index}`);
  const next = addToHistory(many, 'yeni');
  assert.equal(next.length, 20);
  assert.equal(next[0], 'yeni');
});
