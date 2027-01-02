'use strict';

const { ISTANBUL_TIME_ZONE } = require('../../shared/date-time');

const PAGE_SIZE = 10;
const MAX_PAGE = 100000;
const MAX_FILTER_LENGTH = 200;
// Kullanıcı adı da IP adresi de kaydedilememiş eylemler sayfada bu adla görünür.
const UNKNOWN_ACTOR = 'Bilinmiyor';

function toFilterText(value) {
  return typeof value === 'string' ? value.trim().slice(0, MAX_FILTER_LENGTH) : '';
}

// Yönetim sayfasının etkinlik kayıtları: sayfa sayfa liste ve gün özetleri.
function createSiteActivityLogService({ SiteActivityLog, getTurkeyDayBoundsFromTrDateString, now = () => new Date() }) {
  function buildQuery({ action, actor }) {
    const query = {};
    const actionText = toFilterText(action);
    const actorText = toFilterText(actor);
    if (actionText) query.action = actionText;
    if (actorText) query.ipAddress = actorText === UNKNOWN_ACTOR ? { $in: [null, ''] } : actorText;
    return query;
  }

  // `until`: ilk sayfanın yüklendiği an; sonraki sayfalarda geri verilir ki bu sırada eklenen kayıtlar satırları kaydırmasın.
  async function listSiteActivityLogs({ action, actor, trDate, page, until } = {}) {
    const untilDate = new Date(typeof until === 'string' ? until : NaN);
    const end = Number.isNaN(untilDate.getTime()) ? now() : untilDate;
    const query = { ...buildQuery({ action, actor }), timestamp: { $lte: end } };
    if (/^\d{4}-\d{2}-\d{2}$/.test(toFilterText(trDate))) {
      const bounds = getTurkeyDayBoundsFromTrDateString(trDate);
      query.timestamp.$gte = bounds.start;
      query.timestamp.$lt = bounds.end;
    }
    const pageNumber = Math.min(Math.max(Number.parseInt(page, 10) || 1, 1), MAX_PAGE);
    const [total, logs] = await Promise.all([
      SiteActivityLog.countDocuments(query),
      SiteActivityLog.find(query).sort({ timestamp: -1 }).skip((pageNumber - 1) * PAGE_SIZE).limit(PAGE_SIZE).lean()
    ]);
    return { logs, total, page: pageNumber, pageSize: PAGE_SIZE, until: end.toISOString() };
  }

  // İstanbul gününe göre kayıt ve farklı kişi sayısı, yeniden eskiye.
  async function listSiteActivityDays(filters = {}) {
    const day = { $dateToString: { format: '%Y-%m-%d', date: '$timestamp', timezone: ISTANBUL_TIME_ZONE } };
    return SiteActivityLog.aggregate([
      { $match: buildQuery(filters) },
      { $group: { _id: { day, actor: '$ipAddress' }, count: { $sum: 1 } } },
      { $group: { _id: '$_id.day', count: { $sum: '$count' }, actors: { $sum: 1 } } },
      { $sort: { _id: -1 } },
      { $project: { _id: 0, trDate: '$_id', count: 1, actors: 1 } }
    ]);
  }

  return { listSiteActivityDays, listSiteActivityLogs };
}

module.exports = { createSiteActivityLogService };
