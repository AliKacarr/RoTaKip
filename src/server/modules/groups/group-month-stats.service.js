'use strict';

/*
 * Grup dizini (/gruplar) kartlarındaki "bu ay" özeti: ayın başından bugüne okunan toplam miktar. Dizin her açıldığında her grup için sorgu çalışmasın diye sonuçlar kısa
 * süre bellekte tutulur.
 */

const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;

function createGroupMonthStatsService({
  activeUserQuery,
  getGroupCollections,
  istanbulDateKey,
  now = Date.now
}) {
  const cache = new Map();

  async function computeStats(groupId, today) {
    const { users, readingStatuses } = getGroupCollections(groupId);
    const activeUsers = await users.find(activeUserQuery()).select('_id').lean();
    const activeIds = activeUsers.map(user => String(user._id));
    if (!activeIds.length) return { total: 0 };

    const monthStart = `${today.slice(0, 7)}-01`;
    const [row] = await readingStatuses.aggregate([
      { $match: { userId: { $in: activeIds }, date: { $gte: monthStart, $lte: today }, status: 'okudum' } },
      {
        $group: { _id: null, total: { $sum: { $ifNull: ['$amount', 0] } } }
      }
    ]);
    return { total: Math.max(0, Math.round(row?.total || 0)) };
  }

  async function getGroupMonthStats(groupId) {
    const today = istanbulDateKey();
    const cached = cache.get(groupId);
    if (cached && cached.today === today && now() - cached.at < CACHE_TTL_MS) return cached.value;

    const value = await computeStats(groupId, today);
    cache.delete(groupId);
    cache.set(groupId, { at: now(), today, value });
    if (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
    return value;
  }

  return { groupMonthStatsService: { getGroupMonthStats } };
}

module.exports = { CACHE_TTL_MS, createGroupMonthStatsService };
