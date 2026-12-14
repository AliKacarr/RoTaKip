'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { CACHE_TTL_MS, createGroupRankingService } = require('../../../src/server/modules/groups/group-ranking.service');
const { registerGroupRoutes } = require('../../../src/server/modules/groups/group.routes');

const GROUPS = [
  { groupId: 'az-dk', groupName: 'Az Dakika', amountType: 'dakika' },
  { groupId: 'cok-dk', groupName: 'Çok Dakika', amountType: 'dakika' },
  { groupId: 'buyuk-dk', groupName: 'Büyük Dakika', amountType: 'dakika' },
  { groupId: 'sayfa', groupName: 'Sayfa Grubu', amountType: 'sayfa' },
  { groupId: 'esit-dk', groupName: 'Eşit Dakika', amountType: 'dakika' }
];
const MEMBERS = { 'az-dk': 3, 'cok-dk': 12, 'buyuk-dk': 40, sayfa: 4, 'esit-dk': 20 };
const TOTALS = { 'az-dk': 100, 'cok-dk': 900, 'buyuk-dk': 500, sayfa: 5000, 'esit-dk': 100 };

function setup() {
  const calls = { find: 0, filters: [] };
  let clock = 1_000;
  const UserGroup = {
    find(filter) {
      calls.find += 1;
      calls.filters.push(filter);
      const chain = { select: () => chain, lean: async () => GROUPS };
      return chain;
    }
  };
  const { groupRankingService } = createGroupRankingService({
    UserGroup,
    activeUserQuery: () => ({}),
    getGroupCollections: groupId => ({ users: { countDocuments: async () => MEMBERS[groupId] } }),
    groupMonthStatsService: { getGroupMonthStats: async groupId => ({ total: TOTALS[groupId] }) },
    now: () => clock
  });
  return { service: groupRankingService, calls, advance: ms => { clock += ms; } };
}

test('sıralama yalnız herkese açık grupları bu ayki toplama göre dizer, birimleri karıştırmaz', async () => {
  const { service, calls } = setup();
  const result = await service.getRanking({ unit: 'dakika' });

  assert.deepEqual(calls.filters[0], { visibility: 'public' });
  assert.deepEqual(result.groups.map(row => [row.groupId, row.rank]), [
    ['cok-dk', 1], ['buyuk-dk', 2], ['esit-dk', 3], ['az-dk', 4]
  ]);
  assert.equal(result.total, 4);
  assert.deepEqual(result.groups[0], {
    groupId: 'cok-dk', groupName: 'Çok Dakika', groupImage: null, amountType: 'dakika',
    memberCount: 12, monthTotal: 900, rank: 1
  });

  const pages = await service.getRanking({ unit: 'sayfa' });
  assert.deepEqual(pages.groups.map(row => row.groupId), ['sayfa']);
});

test('üye sayısı dilimi sırayı dilimin içinde yeniden numaralar; istenen grupların sırası ayrıca döner', async () => {
  const { service } = setup();
  const small = await service.getRanking({ unit: 'dakika', size: '4' });
  assert.deepEqual(small.groups.map(row => [row.groupId, row.rank]), [['az-dk', 1]]);

  const crowded = await service.getRanking({ unit: 'dakika', size: 'more' });
  // "Daha fazla" üye sayısına bakmaz: tüm gruplar.
  assert.deepEqual(crowded.groups.map(row => row.groupId), ['cok-dk', 'buyuk-dk', 'esit-dk', 'az-dk']);

  const paged = await service.getRanking({ unit: 'dakika', skip: 1, limit: 2, groupIds: ['az-dk', 'sayfa'] });
  assert.deepEqual(paged.groups.map(row => row.groupId), ['buyuk-dk', 'esit-dk']);
  assert.deepEqual(paged.mine.map(row => [row.groupId, row.rank]), [['az-dk', 4]]);
});

test('liste süre dolana kadar bellekten gelir, aynı anda gelen istekler tek hesap yapar', async () => {
  const { service, calls, advance } = setup();
  await Promise.all([service.getRanking(), service.getRanking({ unit: 'sayfa' })]);
  assert.equal(calls.find, 1);

  advance(CACHE_TTL_MS - 1);
  await service.getRanking();
  assert.equal(calls.find, 1);

  advance(2);
  await service.getRanking();
  assert.equal(calls.find, 2);
});

test('GET /api/groups/ranking geçersiz süzgeçleri yok sayar, sayfa boyutunu ve grup listesini sınırlar', async () => {
  const routes = new Map();
  const app = {
    get: (routePath, ...handlers) => routes.set(`GET ${routePath}`, handlers),
    post: () => {},
    put: () => {},
    delete: () => {}
  };
  const UserGroup = {
    find() {
      const chain = { select: () => chain, lean: async () => GROUPS };
      return chain;
    }
  };
  registerGroupRoutes(app, {
    uploadGroupImage: { fields: () => (_req, _res, next) => next(), single: () => (_req, _res, next) => next() },
    UserGroup,
    activeUserQuery: () => ({}),
    getGroupCollections: groupId => ({ users: { countDocuments: async () => MEMBERS[groupId] } }),
    groupMonthStatsService: { getGroupMonthStats: async groupId => ({ total: TOTALS[groupId] }) },
    isSafeGroupId: id => /^[a-z0-9-]+$/.test(id),
    normalizeAmountType: value => (value === 'dakika' ? 'dakika' : 'sayfa')
  });
  const handler = routes.get('GET /api/groups/ranking').at(-1);
  const respond = async query => {
    const res = { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    await handler({ query }, res);
    return res;
  };

  const all = await respond({ size: 'dev', unit: 'litre', limit: '500', skip: '-3' });
  assert.equal(all.statusCode, 200);
  assert.equal(all.body.total, GROUPS.length);
  assert.equal(all.body.groups[0].groupId, 'sayfa');

  const filtered = await respond({ size: '16', unit: 'dakika', limit: '1', groups: 'cok-dk,../x,sayfa' });
  assert.deepEqual(filtered.body.groups.map(row => row.groupId), ['cok-dk']);
  assert.deepEqual(filtered.body.mine.map(row => row.groupId), ['cok-dk']);
});
