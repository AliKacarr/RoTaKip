'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// İstemci dosyası klasik betik olduğundan Node'da sahte bir `window` ile yüklenir.
const source = fs.readFileSync(
  path.join(__dirname, '../../../src/client/features/tesbihat/tesbihat-dini-gunler-data.js'),
  'utf8'
);
const window = {};
vm.runInNewContext(source, { window });
const data = window.RoTaKipTesbihat.diniGunler;
const find = (year, type) => data.entries.find(entry => entry.year === year && entry.type === type);

test('dini günler 2026–2030 arasını sıralı ve hicri takvimle tutarlı kapsar', () => {
  assert.deepEqual(Array.from(data.years), [2026, 2027, 2028, 2029, 2030]);
  const monthStarts = new Map();
  data.entries.forEach((entry, index) => {
    assert.ok(Number.isInteger(entry.startDay), `${entry.year} ${entry.type}`);
    if (index) assert.ok(entry.startDay >= data.entries[index - 1].startDay, `sıra: ${entry.year} ${entry.type}`);
    // Aynı hicri ayın bütün günleri aynı ay başlangıcını vermelidir.
    const [, day, month] = entry.hijri.match(/^(\d+)\S* (.+)$/);
    const start = entry.startDay - Number(day) + 1;
    assert.equal(monthStarts.get(month) ?? start, start, `${entry.year} ${entry.type}`);
    monthStarts.set(month, start);
    // Regaib perşembeyi cumaya bağlayan gecedir.
    if (entry.type === 'regaib') assert.equal(new Date(entry.startDay * 86400000).getUTCDay(), 4);
  });
  // Bayram, arefenin ertesi günü başlar.
  data.years.forEach(year => ['ramazan', 'kurban'].forEach(name => {
    assert.equal(find(year, `${name}Bayrami`).startDay, find(year, `${name}Arefe`).startDay + 1);
  }));
});

test('kalan gün, bugün ve geçmiş durumları', () => {
  const mevlid = find(2026, 'mevlid');
  assert.equal(mevlid.hijri, '11/12 Rebiülevvel 1448');
  const label = (entry, dateKey) => data.status(entry, data.dayNumber(dateKey)).label;
  assert.equal(label(mevlid, '2026-08-14'), '10 gün');
  assert.equal(label(mevlid, '2026-08-23'), 'Yarın akşam');
  assert.equal(label(mevlid, '2026-08-24'), 'Bu akşam');
  assert.equal(label(mevlid, '2026-08-25'), 'Geçti');
  assert.equal(label(find(2026, 'kurbanBayrami'), '2026-05-30'), 'Bugün 4. günü');
  assert.equal(data.next(data.dayNumber('2026-12-24')), find(2027, 'mirac'));
  assert.equal(data.next(data.dayNumber('2030-12-27')), null);
});
