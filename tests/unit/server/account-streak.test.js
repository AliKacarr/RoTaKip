'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  LOGIN_DAYS_MAX,
  createAccountStreakService,
  loginDayList,
  loginStreakSummary
} = require('../../../src/server/modules/accounts/account-streak.service');

// 2026-12-23 12:00 İstanbul.
const NOW = new Date('2026-12-23T09:00:00Z');

test('giriş günleri: alan yokken son serinin günleri loginStreakDate\'ten geriye çıkarılır', () => {
  assert.deepEqual(loginDayList({ loginStreak: 3, loginStreakDate: '2026-12-23' }), ['2026-12-21', '2026-12-22', '2026-12-23']);
});

test('giriş günleri: kayıtlı liste ile seri birleşir, en fazla 14 gün kalır', () => {
  const days = loginDayList({ loginStreak: 20, loginStreakDate: '2026-12-23', loginDays: ['2026-11-01'] });
  assert.equal(days.length, LOGIN_DAYS_MAX);
  assert.equal(days.at(-1), '2026-12-23');
  assert.ok(!days.includes('2026-11-01'));
});

test('özet: kopmuş seride güncel 0, en uzun seri eski seriyi korur', () => {
  const summary = loginStreakSummary({ loginStreak: 5, loginStreakDate: '2026-12-10', longestLoginStreak: 3 }, NOW);
  assert.equal(summary.loginStreak, 0);
  assert.equal(summary.longestLoginStreak, 5);
  assert.equal(summary.today, '2026-12-23');
});

test('günün ilk sayımı seriyi artırır, en uzun seriyi ve günleri yazar', async () => {
  let stored = { _id: 'a1', loginStreak: 2, loginStreakDate: '2026-12-22', longestLoginStreak: 2, loginDays: ['2026-12-21', '2026-12-22'] };
  const query = { select: () => ({ lean: async () => ({ ...stored }) }) };
  const Account = {
    findById: () => query,
    updateOne: async (_filter, update) => {
      stored = { ...stored, ...update.$set };
      return { matchedCount: 1, modifiedCount: 1 };
    }
  };
  const { accountStreakService } = createAccountStreakService({ Account });
  const result = await accountStreakService.recordDailyVisit('a1', NOW);
  assert.equal(result.isNewDay, true);
  assert.equal(result.loginStreak, 3);
  assert.equal(result.longestLoginStreak, 3);
  assert.deepEqual(result.loginDays, ['2026-12-21', '2026-12-22', '2026-12-23']);
  assert.deepEqual(stored.loginDays, ['2026-12-21', '2026-12-22', '2026-12-23']);

  const again = await accountStreakService.recordDailyVisit('a1', NOW);
  assert.equal(again.isNewDay, false);
  assert.equal(again.loginStreak, 3);
});
