'use strict';

/*
 * Gruplar (/gruplar) sıralaması: herkese açık grupların bu ay okuduğu toplam. Bütün liste kısa süre bellekte tutulur;
 * istek geldiğinde birime (dakika/sayfa, birimler toplanmaz) ve üye sayısı dilimine göre süzülüp sayfalanır.
 * Grupların "bu ay" toplamı groupMonthStatsService önbelleğinden gelir.
 */

const CACHE_TTL_MS = 10 * 60 * 1000;
const BATCH_SIZE = 8;
// Dilim anahtarı = istemcideki çipin değeri ("4 kişilik" = 4 kişiye kadar).
const SIZE_BUCKETS = Object.freeze({
  4: Object.freeze([0, 4]),
  16: Object.freeze([5, 16]),
  30: Object.freeze([17, 30]),
  // "Daha fazla" üye sayısına bakmaz: tüm grupları gösterir.
  more: Object.freeze([0, Infinity])
});

function createGroupRankingService({
  UserGroup,
  activeUserQuery,
  getGroupCollections,
  groupMonthStatsService,
  normalizeAmountType = value => (value === 'dakika' ? 'dakika' : 'sayfa'),
  now = Date.now
}) {
  let cache = null;
  let pending = null;

  async function buildRow(group) {
    let memberCount = 0;
    let monthTotal = 0;
    try {
      memberCount = await getGroupCollections(group.groupId).users.countDocuments(activeUserQuery());
    } catch (error) {
      console.error(`Sıralama için üye sayısı alınamadı (${group.groupId}):`, error);
    }
    try {
      const stats = await groupMonthStatsService?.getGroupMonthStats(group.groupId);
      monthTotal = Math.max(0, Number(stats?.total) || 0);
    } catch (error) {
      console.error(`Sıralama için aylık özet alınamadı (${group.groupId}):`, error);
    }
    return {
      groupId: group.groupId,
      groupName: group.groupName || group.groupId,
      groupImage: group.groupImage || null,
      amountType: normalizeAmountType(group.amountType),
      memberCount,
      monthTotal
    };
  }

  async function buildRows() {
    const groups = await UserGroup.find({ visibility: 'public' })
      .select('groupId groupName groupImage amountType')
      .lean();
    const rows = [];
    // Yüzlerce grup için aynı anda sorgu açılmasın diye küçük partilerle hesaplanır.
    for (let index = 0; index < groups.length; index += BATCH_SIZE) {
      rows.push(...await Promise.all(groups.slice(index, index + BATCH_SIZE).map(buildRow)));
    }
    return rows.sort((a, b) =>
      b.monthTotal - a.monthTotal ||
      b.memberCount - a.memberCount ||
      a.groupName.localeCompare(b.groupName, 'tr')
    );
  }

  async function getRows() {
    if (cache && now() - cache.at < CACHE_TTL_MS) return cache.rows;
    if (!pending) {
      pending = buildRows()
        .then(rows => {
          cache = { at: now(), rows };
          return rows;
        })
        .finally(() => { pending = null; });
    }
    return pending;
  }

  function matches(row, { size, unit }) {
    if (unit && row.amountType !== unit) return false;
    const bucket = SIZE_BUCKETS[size];
    return !bucket || (row.memberCount >= bucket[0] && row.memberCount <= bucket[1]);
  }

  async function getRanking({ size = '', unit = '', skip = 0, limit = 50, groupIds = [] } = {}) {
    const ranked = (await getRows())
      .filter(row => matches(row, { size, unit }))
      .map((row, index) => ({ ...row, rank: index + 1 }));
    const wanted = new Set(groupIds);
    return {
      groups: ranked.slice(skip, skip + limit),
      total: ranked.length,
      mine: wanted.size ? ranked.filter(row => wanted.has(row.groupId)) : []
    };
  }

  function invalidate() {
    cache = null;
  }

  return { groupRankingService: { getRanking, invalidate } };
}

module.exports = { CACHE_TTL_MS, SIZE_BUCKETS, createGroupRankingService };
