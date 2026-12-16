'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { HabitWidgetToken } = require('../../../src/server/modules/habit-widget/habit-widget.models');
const {
  choiceChips,
  createHabitWidgetService,
  hashToken,
  readValueOf
} = require('../../../src/server/modules/habit-widget/habit-widget.service');
const { getCeteleConfig } = require('../../../src/server/modules/cetele/cetele.service');
const { isReadingDateAllowedByPolicy } = require('../../../src/server/modules/readings/reading-edit-policy');
const { isSafeGroupId } = require('../../../src/server/shared/group-id');

const lean = value => ({ select: () => ({ lean: async () => value }), lean: async () => value });

const group = {
  groupId: 'okuma1',
  groupName: 'Okuma Grubu',
  readingEditPolicy: 'today',
  ceteleFields: [
    { key: 'kitap', label: 'Kitap okuma', type: 'sayi', unit: 'sayfa', positiveOptions: [10, 20, 'Okudum'], negativeOptions: ['Okumadım'], step: 1, max: 9999 },
    { key: 'kuran', label: "Kur'an", type: 'sayi', unit: 'sayfa', positiveOptions: [1, 2], negativeOptions: [0], step: 1, max: 604, required: true },
    { key: 'not', label: 'Not', type: 'metin' },
    { key: 'eski', label: 'Eski', type: 'sayi', archived: true, positiveOptions: [1], step: 1, max: 9 }
  ]
};

function createService(overrides = {}) {
  const saved = [];
  const service = createHabitWidgetService({
    UserGroup: { findOne: () => lean(group) },
    accountService: { findAccountById: async id => (id === 'a1' ? { _id: 'a1' } : null) },
    ceteleService: {
      configFor: getCeteleConfig,
      saveEntry: async args => {
        saved.push(args);
        return { status: 200 };
      }
    },
    getGroupCollections: () => ({
      ceteleEntries: { findOne: () => lean({ values: { kuran: 2, kitap: 99 } }) },
      readingStatuses: { findOne: () => lean({ status: 'okudum', amount: null, choice: 'Okudum' }) }
    }),
    isReadingDateAllowedByPolicy,
    isSafeGroupId,
    istanbulDateKey: () => '2026-12-16',
    istanbulYesterdayKey: () => '2026-12-15',
    membershipService: { getActiveMembership: async () => ({ authority: 'user' }) },
    ...overrides
  }).habitWidgetService;
  return { service, saved };
}

test('alışkanlık aracı hapları sitedeki sırayla ve değer biçimiyle üretilir', () => {
  assert.deepEqual(choiceChips({ positiveOptions: [5, 'Okudum'], negativeOptions: ['Okumadım', 0] }), [
    { label: '5', done: true, value: 5 },
    { label: 'Okudum', done: true, value: { done: true, choice: 'Okudum' } },
    { label: 'Okumadım', done: false, value: { done: false, choice: 'Okumadım' } },
    { label: '0', done: false, value: { done: false, amount: 0 } }
  ]);
  assert.equal(choiceChips({ positiveOptions: [2.5], negativeOptions: [] })[0].label, '2,5');
});

test('okuma satırı alanın değerine çevrilir', () => {
  assert.equal(readValueOf(null), null);
  assert.equal(readValueOf({ status: 'okudum', amount: 12 }), 12);
  assert.deepEqual(readValueOf({ status: 'okudum', amount: null, choice: 'Okudum' }), { done: true, choice: 'Okudum' });
  assert.deepEqual(readValueOf({ status: 'okumadım', amount: null }), { done: false });
});

test('araç durumu açık alışkanlıkları ve bugünkü değerleri verir', async () => {
  const { service } = createService();
  const state = await service.getState({ group, accountId: 'a1' });
  assert.equal(state.date, '2026-12-16');
  assert.deepEqual(state.group, { groupId: 'okuma1', name: 'Okuma Grubu' });
  assert.deepEqual(state.fields.map(field => field.key), ['kitap', 'kuran', 'not']);
  const [read, kuran, note] = state.fields;
  assert.equal(read.isRead, true);
  // Okuma alanının değeri çetele belgesinden değil okuma satırından gelir.
  assert.deepEqual(read.value, { done: true, choice: 'Okudum' });
  assert.equal(kuran.value, 2);
  assert.equal(kuran.required, true);
  assert.equal(note.value, null);
  assert.deepEqual(note.chips, []);
});

test('araç kaydı yalnız izin verilen güne ve boş olmayan değişikliğe yazılır', async () => {
  const { service, saved } = createService();
  const base = { group, accountId: 'a1', authority: 'user' };
  assert.equal((await service.saveEntry({ ...base, date: '2026-12-15', values: { kuran: 1 } })).status, 403);
  assert.equal((await service.saveEntry({ ...base, date: '2026-12-17', values: { kuran: 1 } })).status, 403);
  assert.equal((await service.saveEntry({ ...base, date: '2026-12-16', values: {} })).status, 400);
  const result = await service.saveEntry({ ...base, date: '2026-12-16', values: { kuran: 1 } });
  assert.equal(result.status, 200);
  assert.equal(result.state.date, '2026-12-16');
  assert.deepEqual(saved, [{ group, userId: 'a1', date: '2026-12-16', values: { kuran: 1 } }]);
});

test('araç anahtarı özetle bulunur; üyeliği biten anahtar silinir', async t => {
  const token = 'a'.repeat(43);
  const deleted = [];
  t.mock.method(HabitWidgetToken, 'findOne', query => lean(query.tokenHash === hashToken(token)
    ? { _id: 't1', accountId: 'a1', groupId: 'okuma1', lastUsedAt: new Date() }
    : null));
  t.mock.method(HabitWidgetToken, 'deleteOne', async query => deleted.push(query));

  const { service } = createService();
  assert.deepEqual(await service.authenticate('kısa'), { code: 'WIDGET_TOKEN_INVALID' });
  assert.deepEqual(await service.authenticate('b'.repeat(43)), { code: 'WIDGET_TOKEN_INVALID' });
  const auth = await service.authenticate(token);
  assert.equal(auth.accountId, 'a1');
  assert.equal(auth.group.groupId, 'okuma1');

  const { service: removed } = createService({ membershipService: { getActiveMembership: async () => null } });
  assert.deepEqual(await removed.authenticate(token), { code: 'NOT_MEMBER' });
  assert.deepEqual(deleted, [{ _id: 't1' }]);
});
