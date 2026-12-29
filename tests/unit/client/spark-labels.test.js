const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../../../src/client/shared/spark-labels.js'), 'utf8');
const window = {};
vm.runInNewContext(source, { window });
const labels = window.RoTaKipSparkLabels;

const bars = values => values.map((value, index) => ({ value, x: (index + 0.5) / values.length * 100, top: value }));

test('en uzun ve en kısa çubuk seçilir, eşitlerde bugüne en yakını', () => {
  const list = bars([10, 90, 30, 10, 90, 50]);
  const { highest, lowest } = labels.pick(list);
  assert.equal(highest, list[4]);
  assert.equal(lowest, list[3]);
});

test('bütün değerler eşitse tek etiket, miktar yoksa hiç etiket çıkmaz', () => {
  assert.equal(labels.pick(bars([20, 20, 20])).lowest, null);
  assert.equal(labels.markup([], 'dakika'), '');
});

test('en uzunun etiketine binecek kısa çubuk etiketlenmez', () => {
  const list = [{ value: 40, x: 50, top: 90 }, { value: 38, x: 53, top: 86 }];
  assert.equal(labels.pick(list).lowest, null);
});

test('birim yalnız en uzun çubukta ve kısaltılmış yazılır', () => {
  const html = labels.markup(bars([10, 90, 50]), 'dakika');
  assert.match(html, />90 dk</);
  assert.match(html, />10</);
});
