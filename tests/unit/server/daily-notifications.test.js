'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  DAILY_NOTIFICATION_TYPES,
  allocateDailyPicks,
  normalizeDailyNotificationTypes
} = require('../../../src/server/modules/inspiration/inspiration.service');

// Tekrarlanabilir sözde rastgele sayı üreteci (mulberry32).
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

test('günlük bildirim: hiçbir kaynaktan elindekinden fazla metin istenmez (tekrar olmaz)', () => {
  const picks = allocateDailyPicks([500, 10, 3], 120, seeded(1));
  assert.equal(picks.reduce((sum, value) => sum + value, 0), 120);
  assert.ok(picks[1] <= 10);
  assert.ok(picks[2] <= 3);
});

test('günlük bildirim: toplam metin istenenden azsa hepsi bir kez alınır', () => {
  assert.deepEqual(allocateDailyPicks([4, 0, 2], 120, seeded(2)), [4, 0, 2]);
  assert.deepEqual(allocateDailyPicks([0, 0], 10, seeded(3)), [0, 0]);
});

test('günlük bildirim: her metnin seçilme şansı eşittir (kaynak payı metin sayısıyla orantılı)', () => {
  const random = seeded(4);
  const totals = [0, 0];
  for (let round = 0; round < 400; round += 1) {
    const picks = allocateDailyPicks([900, 100], 50, random);
    totals[0] += picks[0];
    totals[1] += picks[1];
  }
  const share = totals[1] / (totals[0] + totals[1]);
  assert.ok(share > 0.08 && share < 0.12, `küçük kaynağın payı ~%10 olmalı, ${share}`);
});

test('günlük bildirim türleri: geçersizler atılır, boşsa hepsi', () => {
  assert.deepEqual(normalizeDailyNotificationTypes('hadis,ayet,bilinmeyen'), ['ayet', 'hadis']);
  assert.deepEqual(normalizeDailyNotificationTypes(''), DAILY_NOTIFICATION_TYPES.slice());
  assert.deepEqual(normalizeDailyNotificationTypes('yok'), DAILY_NOTIFICATION_TYPES.slice());
  assert.deepEqual(DAILY_NOTIFICATION_TYPES, ['ayet', 'hadis', 'dua', 'soz', 'hatirlatma']);
});
