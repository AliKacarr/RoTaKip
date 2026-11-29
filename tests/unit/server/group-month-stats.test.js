'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { CACHE_TTL_MS, createGroupMonthStatsService } = require('../../../src/server/modules/groups/group-month-stats.service');

function setup({ activeIds = ['u1', 'u2'], aggregateRows = [] } = {}) {
  const calls = { aggregate: [], usersFind: 0 };
  let clock = 1_000;
  let today = '2026-11-29';
  const { groupMonthStatsService } = createGroupMonthStatsService({
    activeUserQuery: () => ({ visibility: 'active' }),
    getGroupCollections: () => ({
      users: {
        find() {
          calls.usersFind += 1;
          const chain = { select: () => chain, lean: async () => activeIds.map(id => ({ _id: id })) };
          return chain;
        }
      },
      readingStatuses: {
        aggregate: async pipeline => {
          calls.aggregate.push(pipeline);
          return aggregateRows;
        }
      }
    }),
    istanbulDateKey: () => today,
    now: () => clock
  });
  return {
    service: groupMonthStatsService,
    calls,
    advance: ms => { clock += ms; },
    setToday: value => { today = value; }
  };
}

test('bu ay özeti yalnız aktif üyelerin ayın başından bugüne okuduğunu toplar', async () => {
  const { service, calls } = setup({ aggregateRows: [{ _id: null, total: 4320.4 }] });
  const stats = await service.getGroupMonthStats('grup-a');

  assert.deepEqual(stats, { total: 4320 });
  const match = calls.aggregate[0][0].$match;
  assert.deepEqual(match.userId.$in, ['u1', 'u2']);
  assert.deepEqual(match.date, { $gte: '2026-11-01', $lte: '2026-11-29' });
  assert.equal(match.status, 'okudum');
});

test('okuma kaydı yoksa sıfır döner, aktif üye yoksa toplama sorgusu atılmaz', async () => {
  const empty = setup({ aggregateRows: [] });
  assert.deepEqual(await empty.service.getGroupMonthStats('grup-a'), { total: 0 });

  const noMembers = setup({ activeIds: [] });
  assert.deepEqual(await noMembers.service.getGroupMonthStats('grup-b'), { total: 0 });
  assert.equal(noMembers.calls.aggregate.length, 0);
});

test('sonuç süre dolana ya da gün değişene kadar bellekten gelir', async () => {
  const { service, calls, advance, setToday } = setup({ aggregateRows: [{ total: 10 }] });

  await service.getGroupMonthStats('grup-a');
  await service.getGroupMonthStats('grup-a');
  assert.equal(calls.aggregate.length, 1);

  advance(CACHE_TTL_MS + 1);
  await service.getGroupMonthStats('grup-a');
  assert.equal(calls.aggregate.length, 2);

  setToday('2026-11-30');
  await service.getGroupMonthStats('grup-a');
  assert.equal(calls.aggregate.length, 3);
});
