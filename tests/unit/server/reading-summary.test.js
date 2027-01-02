'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createReadingSummaryService,
  currentStreak,
  summarizeMemberReadings
} = require('../../../src/server/modules/readings/reading-summary.service');
const { shiftDateKey } = require('../../../src/server/shared/date-time');

const TODAY = '2026-11-27';
const USER_A = '64b000000000000000000001';
const USER_B = '64b000000000000000000002';
const USER_PASSIVE = '64b000000000000000000003';

function days(...entries) {
  return entries.map(([offset, status, amount]) => ({
    date: shiftDateKey(TODAY, -offset),
    status,
    ...(amount === undefined ? {} : { amount })
  }));
}

test('seri bugün okumadım ise sıfırlanır, bugün boşsa dünden sayılır', () => {
  const run = records => currentStreak(
    new Map(records.map(record => [record.date, record.status])),
    TODAY,
    shiftDateKey
  );
  assert.equal(run(days([0, 'okudum'], [1, 'okudum'], [2, 'okudum'], [4, 'okudum'])), 3);
  assert.equal(run(days([1, 'okudum'], [2, 'okudum'])), 2);
  assert.equal(run(days([0, 'okumadım'], [1, 'okudum'], [2, 'okudum'])), 0);
  assert.equal(run([]), 0);
});

test('özet seriyi, bu ayki ve toplam miktarı verir; bozuk kayıtları atlar', () => {
  const summary = summarizeMemberReadings(
    [...days([0, 'okudum', 12], [1, 'okumadım'], [2, 'okudum'], [30, 'okudum', 5]), { date: 'x', status: 'okudum' }, { date: TODAY, status: 'bilinmiyor' }, null],
    { today: TODAY, shiftDateKey }
  );
  assert.deepEqual(summary, { streak: 1, monthAmount: 12, totalAmount: 17 });
});

function createFakeGroups() {
  const queryOf = result => ({
    select() { return this; },
    lean: async () => result
  });
  const users = {
    '1': [
      { _id: USER_A, authority: 'admin', visibility: 'aktif' },
      { _id: USER_B, authority: 'member', visibility: 'aktif' },
      { _id: USER_PASSIVE, authority: 'member', visibility: 'pasif' }
    ]
  };
  const readings = [
    { userId: USER_A, date: TODAY, status: 'okudum', amount: 10 },
    { userId: USER_A, date: shiftDateKey(TODAY, -1), status: 'okudum' },
    { userId: USER_B, date: TODAY, status: 'okudum' },
    { userId: USER_PASSIVE, date: TODAY, status: 'okudum' }
  ];
  const model = documents => ({
    find: filter => queryOf(documents.filter(item => item.userId === String(filter.userId)))
  });
  return {
    getGroupCollections(groupId) {
      const list = users[groupId === 'okuma' || groupId === 'cetele' ? '1' : '2'] || [];
      return {
        users: {
          findById: id => queryOf(list.find(user => user._id === String(id)) || null),
          countDocuments: async () => list.filter(user => user.visibility !== 'pasif').length
        },
        readingStatuses: model(readings)
      };
    }
  };
}

test('üyelik özeti grupları özetler; pasif üyeleri ve silinmiş grupları eler', async () => {
  const { getGroupCollections } = createFakeGroups();
  const groups = [
    { groupId: 'okuma', groupName: 'Okuma Grubu', amountType: 'dakika' },
    { groupId: 'cetele', groupName: 'Çok alanlı grup', ceteleFields: [{ key: 'kitap', label: 'Kitap okuma', type: 'sayi', unit: 'sayfa', step: 1 }] },
    { groupId: 'pasif', groupName: 'Pasif Üyelik' }
  ];
  const { readingSummaryService } = createReadingSummaryService({
    UserGroup: { find: () => ({ lean: async () => groups }) },
    activeUserQuery: () => ({}),
    getGroupCollections,
    isActiveUser: user => user.visibility !== 'pasif',
    istanbulDateKey: () => TODAY,
    normalizeAmountType: value => (value === 'dakika' ? 'dakika' : 'sayfa'),
    shiftDateKey
  });

  const result = await readingSummaryService.summarizeMemberships({
    okuma: { userId: USER_A },
    cetele: { userId: USER_B },
    pasif: { userId: USER_PASSIVE },
    silinmis: { userId: USER_A }
  });

  assert.deepEqual(result.groups.map(group => group.groupId), ['okuma', 'cetele']);
  assert.deepEqual(result.staleGroupIds.sort(), ['pasif', 'silinmis']);

  assert.deepEqual(result.groups[0], {
    groupId: 'okuma', groupName: 'Okuma Grubu', amountType: 'dakika', memberCount: 2,
    me: { streak: 2, monthAmount: 10, totalAmount: 10 }
  });
  assert.equal(result.groups[1].me.streak, 1);
});

test('oturumda üyelik yoksa sorgu yapılmaz', async () => {
  const { readingSummaryService } = createReadingSummaryService({
    UserGroup: { find: () => { throw new Error('çağrılmamalı'); } },
    istanbulDateKey: () => TODAY,
    shiftDateKey
  });
  assert.deepEqual(await readingSummaryService.summarizeMemberships(undefined), { groups: [], staleGroupIds: [] });
});
