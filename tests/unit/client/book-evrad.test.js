'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SOURCE = fs.readFileSync(path.join(__dirname, '../../../src/client/features/articles/book-evrad.js'), 'utf8');
const CEVSEN = { slug: 'cevsen-i-kebir', kind: 'cevsen' };
const MEALLI = { slug: 'mealli-cevsen-i-kebir', kind: 'cevsen', contentOf: 'cevsen-i-kebir', defaultView: 'meal' };

function load(stored) {
  const store = new Map(stored ? [['rotakip:books:evrad', JSON.stringify(stored)]] : []);
  const window = { localStorage: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) } };
  vm.runInNewContext(SOURCE, { window, document: {} });
  return window.RoTaKipBookEvrad;
}

test('Cevşen Arapça, Mealli Cevşen okunuş ve mealle açılır; seçim kitap başına saklanır', () => {
  const evrad = load();
  const prefs = evrad.preferences();
  assert.equal(evrad.cevsenView(prefs, CEVSEN), 'arapca');
  assert.equal(evrad.cevsenView(prefs, MEALLI), 'tam');
  prefs.cevsen[MEALLI.slug] = 'arapca';
  evrad.save(prefs);
  assert.equal(evrad.cevsenView(evrad.preferences(), MEALLI), 'arapca');
  assert.equal(evrad.cevsenView(evrad.preferences(), CEVSEN), 'arapca');
});

test('eski Cevşen görünüm tercihi korunur, Mealli Cevşen\'i etkilemez; bozuk kayıt varsayılana döner', () => {
  const evrad = load({ length: 'kisa', language: 'tr', cevsen: 'tam' });
  assert.equal(evrad.cevsenView(evrad.preferences(), CEVSEN), 'tam');
  assert.equal(evrad.cevsenView(load({ cevsen: 'arapca' }).preferences(), MEALLI), 'tam');
  assert.equal(evrad.cevsenView(load({ cevsen: { [CEVSEN.slug]: 'yok' } }).preferences(), CEVSEN), 'arapca');
});
