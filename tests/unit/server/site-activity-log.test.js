'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createSiteActivityLogService } = require('../../../src/server/modules/activity/site-activity-log.service');

const NOW = new Date('2027-01-02T12:00:00Z');
const BOUNDS = { start: new Date('2026-12-31T21:00:00Z'), end: new Date('2027-01-01T21:00:00Z') };

function createService() {
  const calls = {};
  const SiteActivityLog = {
    countDocuments: async () => 34,
    aggregate: async pipeline => { calls.pipeline = pipeline; return []; },
    find(query) {
      calls.query = query;
      const cursor = {
        sort: () => cursor,
        skip: value => { calls.skip = value; return cursor; },
        limit: value => { calls.limit = value; return cursor; },
        lean: async () => []
      };
      return cursor;
    }
  };
  const service = createSiteActivityLogService({
    SiteActivityLog, getTurkeyDayBoundsFromTrDateString: () => BOUNDS, now: () => NOW
  });
  return { calls, service };
}

test('etkinlik kayıtları sayfa sayfa ve ilk yükleme anına göre sabit gelir', async () => {
  const { calls, service } = createService();
  const first = await service.listSiteActivityLogs();
  assert.deepEqual([calls.skip, calls.limit, first.total, first.page, first.until], [0, 10, 34, 1, NOW.toISOString()]);

  const until = '2027-01-02T11:00:00.000Z';
  const third = await service.listSiteActivityLogs({ page: '3', until });
  assert.equal(calls.skip, 20);
  assert.deepEqual(calls.query, { timestamp: { $lte: new Date(until) } });
  assert.equal(third.until, until);
});

test('eylem, kişi ve gün birlikte süzülür', async () => {
  const { calls, service } = createService();
  await service.listSiteActivityLogs({ action: 'grup_silme', actor: 'ayse', trDate: '2027-01-01' });
  assert.deepEqual(calls.query, {
    action: 'grup_silme', ipAddress: 'ayse', timestamp: { $lte: NOW, $gte: BOUNDS.start, $lt: BOUNDS.end }
  });
  await service.listSiteActivityDays({ actor: 'Bilinmiyor' });
  assert.deepEqual(calls.pipeline[0], { $match: { ipAddress: { $in: [null, ''] } } });
});

test('geçersiz parametreler sorguya girmez', async () => {
  const { calls, service } = createService();
  await service.listSiteActivityLogs({ action: { $ne: null }, actor: ['x'], trDate: '2027', page: '-4', until: 'dün' });
  assert.deepEqual(calls.query, { timestamp: { $lte: NOW } });
  assert.equal(calls.skip, 0);
});
