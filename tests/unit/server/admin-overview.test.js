'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const { createAdminOverviewService } = require('../../../src/server/modules/activity/admin-overview.service');

const MB = 1024 * 1024;
const day = number => new Date(Date.UTC(2027, 0, number));

// Serviste kullanılan süzgeçler kadar: eşitlik/boş değer, $in, $or ve iki alanı karşılaştıran $expr.
function matches(document, filter) {
  return Object.entries(filter).every(([key, expected]) => {
    if (key === '$or') return expected.some(part => matches(document, part));
    if (key === '$expr') {
      const [left, right] = expected.$gt.map(path => document[path.slice(1)]);
      return left > right;
    }
    if (expected?.$ne !== undefined) return document[key] !== expected.$ne;
    if (expected?.$in) return expected.$in.some(value => String(value) === String(document[key]));
    return expected === null ? document[key] == null : document[key] === expected;
  });
}

function createService(data = {}, overrides = {}) {
  const getCollection = async name => ({
    find(filter) {
      const items = (data[name] || []).filter(document => matches(document, filter));
      const cursor = { sort: () => cursor, limit: () => cursor, toArray: async () => items };
      return cursor;
    },
    async updateMany(filter, update) {
      const items = (data[name] || []).filter(document => matches(document, filter));
      items.forEach(document => Object.assign(document, update.$set));
      return { matchedCount: items.length };
    }
  });
  const UserGroup = {
    db: { base: mongoose },
    find: filter => ({ select: () => ({ lean: async () => (data.usergroups || []).filter(group => matches(group, filter)) }) })
  };
  return createAdminOverviewService({
    UserGroup,
    Account: { countDocuments: async () => 0 },
    SiteActivityLog: { distinct: async () => [] },
    activeUserQuery: () => ({}),
    listJobs: async () => [],
    listRecentErrors: async () => [],
    getGroupCollections: groupId => {
      const model = name => ({
        findOne: filter => ({
          sort: () => ({
            select: () => ({
              lean: async () => (data[`${name}_${groupId}`] || []).filter(item => matches(item, filter))
                .sort((a, b) => b.date.localeCompare(a.date))[0] || null
            })
          })
        }),
        countDocuments: async () => 3
      });
      return { users: model('users'), readingStatuses: model('okuma'), ceteleEntries: model('cetele') };
    },
    getCollection,
    getDatabaseUsage: async () => [
      { name: 'yedek', collections: 77, bytes: 12 * MB },
      { name: 'site', collections: 134, bytes: 180 * MB }
    ],
    now: () => day(20),
    ...overrides
  });
}

test('yönetim özeti koleksiyon ve depolamayı kümedeki bütün veritabanlarından toplar', async () => {
  const { usage, pending } = await createService().getAdminOverview();
  assert.equal(usage.collections, 211);
  assert.equal(usage.collectionLimit, 500);
  assert.equal(usage.remainingGroups, 72);
  assert.equal(usage.storageBytes, 192 * MB);
  assert.deepEqual(usage.databases.map(database => database.name), ['site', 'yedek']);
  assert.deepEqual(pending, []);
});

test('kullanım bilgisi alınamazsa bekleyenler yine gösterilir', async t => {
  t.mock.method(console, 'error', () => {});
  const service = createService(
    { ilahi_onerileri: [{ videoId: 'aaaaaaaaaaa', oneriSayisi: 2, sonTarih: day(1) }] },
    { getDatabaseUsage: async () => { throw new Error('yetki yok'); } }
  );
  const { usage, pending } = await service.getAdminOverview();
  assert.equal(usage, null);
  assert.equal(pending.length, 1);
});

test('bekleyenler yeniden eskiye sıralanır; listeye eklenen ilahi, silinen grup ve silinen yorum gösterilmez', async () => {
  const commentId = 'a'.repeat(24);
  const { pending } = await createService({
    ilahiler: [{ videoId: 'eklenmis', baslik: 'Eklenmiş ilahi' }],
    ilahi_onerileri: [
      { videoId: 'yeni-oneri', oneriSayisi: 3, sonTarih: day(2) },
      { videoId: 'eklenmis', oneriSayisi: 1, sonTarih: day(9) }
    ],
    ilahi_bildirimleri: [{ videoId: 'eklenmis', bildirimSayisi: 1, sebepler: { kalite: 1 }, sonTarih: day(3) }],
    usergroups: [{ groupId: 'grup1', groupName: 'Birinci Grup' }],
    grup_bildirimleri: [
      { groupId: 'grup1', bildirimSayisi: 4, sebepler: { uygunsuz: 4 }, sonTarih: day(5) },
      { groupId: 'silinmis', bildirimSayisi: 1, sebepler: { spam: 1 }, sonTarih: day(6) }
    ],
    video_kullanici_yorumlari: [{ _id: commentId, metin: 'Site yorumu' }],
    video_yorum_bildirimleri: [
      { yorumId: commentId, yazarId: 'x', videoId: 'v1', neden: 'spam', tarih: day(4) },
      { yorumId: commentId, yazarId: 'y', videoId: 'v1', neden: 'spam', tarih: day(1) },
      { yorumId: 'silinmis-yorum', yazarId: 'x', videoId: 'v1', neden: 'spam', tarih: day(8) }
    ]
  }).getAdminOverview();

  assert.deepEqual(pending.map(({ type, title, count, reasons }) => [type, title, count, reasons]), [
    ['grup-bildirimi', 'Birinci Grup', 4, ['uygunsuz']],
    ['yorum-bildirimi', 'Site yorumu', 2, ['spam']],
    ['ilahi-bildirimi', 'Eklenmiş ilahi', 1, ['kalite']],
    ['ilahi-onerisi', 'youtu.be/yeni-oneri', 3, []]
  ]);
  assert.doesNotMatch(JSON.stringify(pending), /yazarId/);
});

test('incelenen kayıt kalkar; sonradan yeniden bildirilen grup geri gelir, öneri gelmez', async () => {
  const data = {
    usergroups: [{ groupId: 'grup1', groupName: 'Birinci Grup' }],
    grup_bildirimleri: [{ groupId: 'grup1', bildirimSayisi: 1, sonTarih: day(5) }],
    ilahi_onerileri: [{ videoId: 'oneri', oneriSayisi: 1, sonTarih: day(5) }]
  };
  const service = createService(data);
  const seenAt = day(5).toISOString();
  assert.equal(await service.markPendingReviewed({ type: 'grup-bildirimi', id: 'grup1', seenAt }), true);
  assert.equal(await service.markPendingReviewed({ type: 'ilahi-onerisi', id: 'oneri', seenAt }), true);
  assert.equal(data.grup_bildirimleri[0].durum, 'incelendi');
  assert.deepEqual((await service.getAdminOverview()).pending, []);

  data.grup_bildirimleri[0].sonTarih = day(6);
  data.ilahi_onerileri[0].sonTarih = day(6);
  assert.deepEqual((await service.getAdminOverview()).pending.map(item => item.type), ['grup-bildirimi']);
});

test('geçersiz tür veya kimlik incelendi olarak işaretlenmez', async () => {
  const service = createService();
  assert.equal(await service.markPendingReviewed({ type: 'constructor', id: 'grup1' }), false);
  assert.equal(await service.markPendingReviewed({ type: 'grup-bildirimi', id: { $ne: null } }), false);
  assert.equal(await service.markPendingReviewed({ type: 'grup-bildirimi', id: 'yok' }), false);
});

test('hareketsiz gruplarda kendiliğinden yazılan "okumadım" satırları kayıt sayılmaz', async () => {
  const { inactiveGroups } = await createService({
    usergroups: [
      { groupId: 'duran', groupName: 'Duran Grup', createdAt: new Date('2026-01-01') },
      { groupId: 'ceteleli', createdAt: new Date('2026-01-01') },
      { groupId: 'bos', createdAt: new Date('2026-01-01') },
      { groupId: 'yeni', createdAt: day(15) }
    ],
    okuma_duran: [{ status: 'okudum', date: '2026-12-01' }, { status: 'okumadım', date: '2027-01-19' }],
    okuma_ceteleli: [{ status: 'okudum', date: '2026-11-01' }],
    cetele_ceteleli: [{ date: '2027-01-10' }]
  }).getAdminOverview();
  assert.deepEqual(inactiveGroups, [
    { groupId: 'bos', groupName: 'bos', lastRecord: null, memberCount: 3 },
    { groupId: 'duran', groupName: 'Duran Grup', lastRecord: '2026-12-01', memberCount: 3 }
  ]);
});

test('aktif kişilerde IP adresleri misafir sayılır', async () => {
  const { growth } = await createService({}, {
    SiteActivityLog: { distinct: async () => ['ayse', 'ali.veli', '10.0.0.1', '::ffff:10.0.0.2', '::1'] }
  }).getAdminOverview();
  assert.deepEqual(growth.activeWeek, { accounts: 2, guests: 3 });
});

test('gizlenen yorum bekleyenlerden çıkıp gizlenenlere geçer, yeniden gösterilebilir', async () => {
  const data = {
    video_yorumlari: [{ yorumId: 'Ugx_1', metin: 'YouTube yorumu' }],
    video_yorum_bildirimleri: [
      { yorumId: 'Ugx_1', yazarId: 'x', videoId: 'v1', neden: 'spam', tarih: day(4) },
      { yorumId: 'Ugx_1', yazarId: 'y', videoId: 'v1', neden: 'taciz', tarih: day(3) }
    ]
  };
  const service = createService(data);
  assert.equal((await service.getAdminOverview()).pending[0].source, 'youtube');

  assert.equal(await service.setCommentHidden({ id: 'Ugx_1', hidden: true }), true);
  let overview = await service.getAdminOverview();
  assert.deepEqual(overview.pending, []);
  assert.deepEqual(overview.hiddenComments.map(item => [item.id, item.count]), [['Ugx_1', 2]]);

  await service.setCommentHidden({ id: 'Ugx_1', hidden: false });
  overview = await service.getAdminOverview();
  assert.deepEqual([overview.pending, overview.hiddenComments], [[], []]);

  assert.equal(await service.setCommentHidden({ id: 'yok', hidden: true }), false);
  assert.equal(await service.setCommentHidden({ id: 'Ugx_1', hidden: 'evet' }), false);
});
