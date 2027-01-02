'use strict';

const { isIP } = require('node:net');
const { istanbulDateKey, shiftDateKey } = require('../../shared/date-time');

const ILAHIS = 'ilahiler';
const ILAHI_SUGGESTIONS = 'ilahi_onerileri';
const ILAHI_REPORTS = 'ilahi_bildirimleri';
const GROUP_REPORTS = 'grup_bildirimleri';
const COMMENT_REPORTS = 'video_yorum_bildirimleri';
const SITE_COMMENTS = 'video_kullanici_yorumlari';
const YOUTUBE_COMMENTS = 'video_yorumlari';

// Ücretsiz Atlas kümesinin (M0) sınırları; ikisi de kümedeki bütün veritabanlarının toplamı için geçerlidir.
const COLLECTION_LIMIT = 500;
const STORAGE_LIMIT_BYTES = 512 * 1024 * 1024;
// Her grup users_, readingstatuses_, cetele_ ve announcements_ koleksiyonlarını açar (group.models.js).
const COLLECTIONS_PER_GROUP = 4;

const DAY_MS = 24 * 60 * 60 * 1000;
// Bu kadar gündür kayıt girilmeyen grup "hareketsiz" sayılır.
const INACTIVE_GROUP_DAYS = 30;

const MAX_PENDING_PER_TYPE = 50;
const MAX_ID_LENGTH = 100;
const OBJECT_ID_PATTERN = /^[a-f0-9]{24}$/i;

// Kayıt türü → koleksiyonu, kimlik alanı ve en son bildirim zamanının tutulduğu alan.
const PENDING_TYPES = Object.freeze({
  'ilahi-onerisi': { collection: ILAHI_SUGGESTIONS, key: 'videoId', dateField: 'sonTarih' },
  'grup-bildirimi': { collection: GROUP_REPORTS, key: 'groupId', dateField: 'sonTarih' },
  'ilahi-bildirimi': { collection: ILAHI_REPORTS, key: 'videoId', dateField: 'sonTarih' },
  'yorum-bildirimi': { collection: COMMENT_REPORTS, key: 'yorumId', dateField: 'tarih' }
});

// İncelenmiş bir bildirim, incelemeden sonra yeniden bildirilirse tekrar bekleyenlere düşer.
function reportedSinceReview(dateField) {
  return { $or: [{ incelenmeTarihi: null }, { $expr: { $gt: [`$${dateField}`, '$incelenmeTarihi'] } }] };
}

function newestFirst(a, b) {
  return new Date(b.lastDate) - new Date(a.lastDate);
}

function createAdminOverviewService({
  Account,
  SiteActivityLog,
  UserGroup,
  activeUserQuery,
  getCollection,
  getDatabaseUsage,
  getGroupCollections,
  listJobs,
  listRecentErrors,
  now = () => new Date()
}) {
  async function findPending(type, filter) {
    const { collection, dateField } = PENDING_TYPES[type];
    return (await getCollection(collection))
      .find(filter)
      .sort({ [dateField]: -1 })
      .limit(MAX_PENDING_PER_TYPE)
      .toArray();
  }

  async function findBy(collectionName, key, values, projection) {
    if (!values.length) return new Map();
    const documents = await (await getCollection(collectionName))
      .find({ [key]: { $in: values } }, { projection: { _id: 0, [key]: 1, ...projection } })
      .toArray();
    return new Map(documents.map(document => [String(document[key]), document]));
  }

  // İncelenen öneri yeniden önerilse de geri gelmez; listeye eklenmiş ilahi artık beklemiyordur.
  async function listIlahiSuggestions() {
    const documents = await findPending('ilahi-onerisi', { incelenmeTarihi: null });
    const added = await findBy(ILAHIS, 'videoId', documents.map(document => document.videoId), {});
    return documents.filter(document => !added.has(document.videoId)).map(document => ({
      type: 'ilahi-onerisi',
      id: document.videoId,
      title: `youtu.be/${document.videoId}`,
      url: `https://www.youtube.com/watch?v=${encodeURIComponent(document.videoId)}`,
      count: document.oneriSayisi || 1,
      reasons: [],
      lastDate: document.sonTarih
    }));
  }

  // Silinmiş grubun bildirimi gösterilmez.
  async function listGroupReports() {
    const documents = await findPending('grup-bildirimi', reportedSinceReview('sonTarih'));
    if (!documents.length) return [];
    const groups = await UserGroup.find({ groupId: { $in: documents.map(document => document.groupId) } })
      .select('groupId groupName')
      .lean();
    const names = new Map(groups.map(group => [group.groupId, group.groupName || group.groupId]));
    return documents.filter(document => names.has(document.groupId)).map(document => ({
      type: 'grup-bildirimi',
      id: document.groupId,
      title: names.get(document.groupId),
      url: `/grup/${encodeURIComponent(document.groupId)}/`,
      count: document.bildirimSayisi || 1,
      reasons: Object.keys(document.sebepler || {}),
      lastDate: document.sonTarih
    }));
  }

  async function listIlahiReports() {
    const documents = await findPending('ilahi-bildirimi', reportedSinceReview('sonTarih'));
    const ilahis = await findBy(ILAHIS, 'videoId', documents.map(document => document.videoId), { baslik: 1 });
    return documents.filter(document => ilahis.has(document.videoId)).map(document => ({
      type: 'ilahi-bildirimi',
      id: document.videoId,
      title: ilahis.get(document.videoId).baslik || document.videoId,
      url: `https://www.youtube.com/watch?v=${encodeURIComponent(document.videoId)}`,
      count: document.bildirimSayisi || 1,
      reasons: Object.keys(document.sebepler || {}),
      lastDate: document.sonTarih
    }));
  }

  // Bildirimler kişi başına ayrı kayıttır; aynı yorumunkiler birleştirilir. Silinmiş yorum gösterilmez.
  async function toCommentItems(documents) {
    const ids = [...new Set(documents.map(document => document.yorumId))];
    const ObjectId = UserGroup.db.base.Types.ObjectId;
    const [siteComments, youtubeComments] = await Promise.all([
      findBy(SITE_COMMENTS, '_id', ids.filter(id => OBJECT_ID_PATTERN.test(id)).map(id => new ObjectId(id)), { _id: 1, metin: 1 }),
      findBy(YOUTUBE_COMMENTS, 'yorumId', ids, { metin: 1 })
    ]);
    return ids.flatMap(id => {
      const comment = siteComments.get(id) || youtubeComments.get(id);
      if (!comment) return [];
      const reports = documents.filter(document => document.yorumId === id);
      return [{
        type: 'yorum-bildirimi',
        id,
        source: siteComments.has(id) ? 'site' : 'youtube',
        title: String(comment.metin || ''),
        url: `/videolar?izle=${encodeURIComponent(reports[0].videoId)}`,
        count: reports.length,
        reasons: [...new Set(reports.map(report => report.neden).filter(Boolean))],
        lastDate: reports[0].tarih
      }];
    });
  }

  async function listCommentReports() {
    return toCommentItems(await findPending('yorum-bildirimi', { gizli: { $ne: true }, ...reportedSinceReview('tarih') }));
  }

  async function listHiddenComments() {
    return toCommentItems(await findPending('yorum-bildirimi', { gizli: true }));
  }

  // Yorumu sitede gizler ya da yeniden gösterir (video-comment.service.js `gizli` kayıtları listelemez); ikisi de
  // bildirimi incelenmiş sayar. Yorum silinmez.
  async function setCommentHidden({ id, hidden }) {
    if (typeof id !== 'string' || !id || id.length > MAX_ID_LENGTH || typeof hidden !== 'boolean') return false;
    const result = await (await getCollection(COMMENT_REPORTS))
      .updateMany({ yorumId: id }, { $set: { gizli: hidden, durum: 'incelendi', incelenmeTarihi: now() } });
    return result.matchedCount > 0;
  }

  async function getUsage() {
    const databases = await getDatabaseUsage();
    const sum = key => databases.reduce((total, database) => total + database[key], 0);
    const collections = sum('collections');
    return {
      collections,
      collectionLimit: COLLECTION_LIMIT,
      remainingGroups: Math.max(0, Math.floor((COLLECTION_LIMIT - collections) / COLLECTIONS_PER_GROUP)),
      storageBytes: sum('bytes'),
      storageLimitBytes: STORAGE_LIMIT_BYTES,
      databases: [...databases].sort((a, b) => b.collections - a.collections)
    };
  }

  // Etkinlik kaydında girişli kişi kullanıcı adıyla, misafir IP adresiyle yazılıdır (activity.service.js resolveLogActor).
  async function countActive(since) {
    const actors = (await SiteActivityLog.distinct('ipAddress', { timestamp: { $gt: since } })).filter(Boolean);
    const guests = actors.filter(actor => isIP(String(actor))).length;
    return { accounts: actors.length - guests, guests };
  }

  async function getGrowth() {
    const daysAgo = count => new Date(now().getTime() - count * DAY_MS);
    const [accounts, newAccounts, previousNewAccounts, activeDay, activeWeek] = await Promise.all([
      Account.countDocuments({}),
      Account.countDocuments({ createdAt: { $gt: daysAgo(7) } }),
      Account.countDocuments({ createdAt: { $gt: daysAgo(14), $lte: daysAgo(7) } }),
      countActive(daysAgo(1)),
      countActive(daysAgo(7))
    ]);
    return { accounts, newAccounts, previousNewAccounts, activeDay, activeWeek };
  }

  // "okumadım" satırlarını sunucu dışındaki süreç de kendiliğinden yazar; grubun yaşadığını yalnız "okudum"
  // ve çetele kayıtları gösterir.
  async function findInactiveGroup(group, limitKey) {
    const { ceteleEntries, readingStatuses, users } = getGroupCollections(group.groupId);
    const latest = (model, filter) => model.findOne(filter).sort({ date: -1 }).select('date').lean();
    const [reading, entry] = await Promise.all([latest(readingStatuses, { status: 'okudum' }), latest(ceteleEntries, {})]);
    const lastRecord = [reading?.date, entry?.date].filter(Boolean).sort().at(-1) || null;
    // Hiç kayıt girilmemiş grup kuruluş gününden sayılır.
    const activeUntil = lastRecord || (group.createdAt ? istanbulDateKey(new Date(group.createdAt)) : '');
    if (activeUntil >= limitKey) return null;
    return {
      groupId: group.groupId,
      groupName: group.groupName || group.groupId,
      lastRecord,
      memberCount: await users.countDocuments(activeUserQuery())
    };
  }

  async function listInactiveGroups() {
    const limitKey = shiftDateKey(istanbulDateKey(now()), -INACTIVE_GROUP_DAYS);
    const groups = await UserGroup.find({}).select('groupId groupName createdAt').lean();
    const inactive = await Promise.all(groups.map(group => findInactiveGroup(group, limitKey)));
    return inactive.filter(Boolean).sort((a, b) => (a.lastRecord || '').localeCompare(b.lastRecord || ''));
  }

  // Bir bölüm alınamasa da (null) sayfadaki diğer bölümler gösterilir.
  function optional(label, promise) {
    return promise.catch(error => {
      console.error(`${label} alınamadı:`, error);
      return null;
    });
  }

  async function getAdminOverview() {
    const [usage, growth, errors, jobs, inactiveGroups, hiddenComments, ...pending] = await Promise.all([
      optional('Veritabanı kullanımı', getUsage()),
      optional('Hesap ve ziyaret sayıları', getGrowth()),
      optional('Sunucu hataları', listRecentErrors()),
      optional('Arka plan işleri', listJobs()),
      optional('Hareketsiz gruplar', listInactiveGroups()),
      optional('Gizlenen yorumlar', listHiddenComments()),
      listIlahiSuggestions(),
      listGroupReports(),
      listIlahiReports(),
      listCommentReports()
    ]);
    return { usage, growth, errors, jobs, inactiveGroups, hiddenComments, pending: pending.flat().sort(newestFirst) };
  }

  // `seenAt`: yöneticinin ekranda gördüğü son bildirimin zamanı; ondan sonra gelen bildirim incelenmiş sayılmaz.
  async function markPendingReviewed({ type, id, seenAt }) {
    if (!Object.hasOwn(PENDING_TYPES, type) || typeof id !== 'string' || !id || id.length > MAX_ID_LENGTH) return false;
    const seenDate = new Date(seenAt);
    const reviewedAt = typeof seenAt === 'string' && seenDate < now() ? seenDate : now();
    const { collection, key } = PENDING_TYPES[type];
    const result = await (await getCollection(collection))
      .updateMany({ [key]: id }, { $set: { durum: 'incelendi', incelenmeTarihi: reviewedAt } });
    return result.matchedCount > 0;
  }

  return { getAdminOverview, markPendingReviewed, setCommentHidden };
}

module.exports = { createAdminOverviewService };
