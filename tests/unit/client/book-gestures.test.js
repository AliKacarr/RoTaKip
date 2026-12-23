'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = readFileSync(resolve(__dirname, '../../../src/client/features/articles/book-gestures.js'), 'utf8');

function setup() {
  const listeners = new Map();
  const actions = [];
  const window = {};
  let enabled = true;
  vm.runInNewContext(source, { window, document: { documentElement: { clientWidth: 390 } } });
  const host = { addEventListener: (type, listener) => listeners.set(type, listener) };
  window.RoTaKipBookGestures.bind(host, {
    enabled: () => enabled,
    turn: direction => actions.push(direction),
    openDrawer: () => actions.push('Fihrist')
  });

  function fire(type, clientX, extra = {}) {
    let handled = false;
    listeners.get(type)({
      pointerType: 'touch', isPrimary: true, button: 0, pointerId: 1,
      detail: 1, clientX, clientY: 300, timeStamp: 0,
      target: { closest: () => null },
      stopImmediatePropagation: () => { handled = true; },
      preventDefault() {},
      ...extra
    });
    return handled;
  }

  function swipe(from, to) {
    fire('pointerdown', from);
    fire('pointermove', to);
    fire('pointerup', to);
    return fire('click', to);
  }

  return { actions, fire, swipe, disable: () => { enabled = false; } };
}

test('sola kaydırma ilerler, sağa kaydırma geri gider ve ikincil tıklama yutulur', () => {
  const { actions, swipe } = setup();
  assert.equal(swipe(300, 65), true);
  assert.equal(swipe(140, 340), true);
  assert.deepEqual(actions, [1, -1]);
});

test('sol kenardan başlayan sağa kaydırma yalnızca fihristi açar', () => {
  const { actions, swipe } = setup();
  assert.equal(swipe(12, 310), true);
  assert.deepEqual(actions, ['Fihrist']);
});

test('kenardaki lügat kelimesi tek dokunuşu alır, yatay kaydırmayı engellemez', () => {
  const { actions, fire } = setup();
  const word = { target: { closest: selector => selector === '.book-word' ? {} : null } };
  fire('pointerdown', 15, word);
  fire('pointerup', 15, word);
  assert.equal(fire('click', 15, word), false);
  assert.deepEqual(actions, []);
  fire('pointerdown', 15, word);
  fire('pointermove', 180, word);
  fire('pointerup', 220, word);
  assert.equal(fire('click', 220, word), true);
  assert.deepEqual(actions, ['Fihrist']);
  // Arapça ibare de lügat kelimesi gibi kendi dokunuşunu alır.
  const passage = { target: { closest: selector => selector === '.book-passage' ? {} : null } };
  fire('pointerdown', 15, passage);
  fire('pointerup', 15, passage);
  assert.equal(fire('click', 15, passage), false);
  assert.deepEqual(actions, ['Fihrist']);
});

test('kenardaki tefsir ayetine dokunmak sayfa çevirmez, kaydırma yine çevirir', () => {
  const { actions, fire } = setup();
  const verse = { target: { closest: selector => selector === '[data-ayah][role="button"]' ? {} : null } };
  fire('pointerdown', 355, verse);
  fire('pointerup', 355, verse);
  assert.equal(fire('click', 355, verse), false);
  assert.deepEqual(actions, []);
  fire('pointerdown', 355, verse);
  fire('pointermove', 120, verse);
  fire('pointerup', 120, verse);
  assert.equal(fire('click', 120, verse), true);
  assert.deepEqual(actions, [1]);
});

test('kenar dokunuşları sayfa çevirir, orta ve düğme dokunuşları olaylarını korur', () => {
  const { fire, actions, disable } = setup();
  assert.equal(fire('click', 50), true);
  assert.equal(fire('click', 355), true);
  assert.equal(fire('click', 190), false);
  assert.equal(fire('click', 355, { detail: 0 }), false);
  assert.equal(fire('click', 355, { target: { closest: () => ({}) } }), false);
  disable();
  assert.equal(fire('click', 355), false);
  assert.deepEqual(actions, [-1, 1]);
});

test('mobil kenar dokunuşu click olayı gelmese de çalışır, gelirse iki sayfa çevirmez', () => {
  const { actions, fire } = setup();
  fire('pointerdown', 350);
  fire('pointerup', 350, { timeStamp: 90 });
  assert.deepEqual(actions, [1]);
  assert.equal(fire('click', 350), true);
  assert.deepEqual(actions, [1]);
});

test('dikey başlayan hareket, uzun basma ve ikinci parmak sayfa çevirmez', () => {
  const { actions, fire } = setup();
  fire('pointerdown', 12);
  fire('pointermove', 12, { clientY: 360 });
  fire('pointerup', 135, { clientY: 355 });
  assert.equal(fire('click', 135), true);
  fire('pointerdown', 355);
  fire('pointerup', 355, { timeStamp: 700 });
  assert.equal(fire('click', 355), true);
  fire('pointerdown', 12);
  fire('pointerdown', 290, { pointerId: 2, isPrimary: false });
  fire('pointerup', 280);
  assert.deepEqual(actions, []);
});
