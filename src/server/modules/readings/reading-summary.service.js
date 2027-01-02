'use strict';

/*
 * Sayfam için üyelik özeti (GET /api/my-groups/summary): profil kartının "en çok" kutuları ve grup satırları.
 * Hesabın her aktif grubu için kişinin güncel serisi, bu ayki ve tüm zamanlardaki miktarı ile üye sayısı.
 * Birimler (sayfa/dakika) gruptan gruba değiştiği için miktarlar toplanmaz.
 * Hesaplar saf fonksiyonlardır (birim testli); servis yalnız sorguları toplar.
 */

const mongoose = require('mongoose');

const MAX_GROUPS = 30;
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

// Haftalık tablodaki seri kuralı: bugün okumadım ise 0; bugün boşsa dünden geriye sayılır.
function currentStreak(statusByDate, today, shiftDateKey) {
  const todayStatus = statusByDate.get(today);
  if (todayStatus === 'okumadım') return 0;
  let cursor = todayStatus === 'okudum' ? today : shiftDateKey(today, -1);
  let streak = 0;
  while (statusByDate.get(cursor) === 'okudum') {
    streak += 1;
    cursor = shiftDateKey(cursor, -1);
  }
  return streak;
}

function summarizeMemberReadings(records, { today, shiftDateKey }) {
  const statusByDate = new Map();
  const amountByDate = new Map();
  (Array.isArray(records) ? records : []).forEach(record => {
    if (!record || typeof record.date !== 'string' || !DATE_KEY.test(record.date)) return;
    if (record.status !== 'okudum' && record.status !== 'okumadım') return;
    statusByDate.set(record.date, record.status);
    if (record.status === 'okudum' && Number.isFinite(Number(record.amount)) && record.amount !== null) {
      amountByDate.set(record.date, Number(record.amount));
    }
  });

  const month = today.slice(0, 7);
  let monthAmount = 0;
  let totalAmount = 0;
  amountByDate.forEach((amount, date) => {
    totalAmount += amount;
    if (date.startsWith(month)) monthAmount += amount;
  });

  return { streak: currentStreak(statusByDate, today, shiftDateKey), monthAmount, totalAmount };
}

function createReadingSummaryService({
  activeUserQuery,
  getGroupCollections,
  isActiveUser,
  istanbulDateKey,
  normalizeAmountType,
  shiftDateKey,
  UserGroup
}) {
  async function summarizeGroup(group, membership, { today }) {
    const memberId = String(membership.userId || '');
    const { users, readingStatuses } = getGroupCollections(group.groupId);
    const user = mongoose.Types.ObjectId.isValid(memberId)
      ? await users.findById(memberId).select('_id visibility').lean()
      : null;
    if (!user || !isActiveUser(user)) return null;

    const memberCount = await users.countDocuments(activeUserQuery());
    const records = await readingStatuses.find({ userId: memberId })
      .select('date status amount -_id').lean();

    return {
      groupId: group.groupId,
      groupName: group.groupName,
      amountType: normalizeAmountType(group.amountType),
      memberCount,
      me: summarizeMemberReadings(records, { today, shiftDateKey })
    };
  }

  // Oturum kaydı tek başına üyelik kanıtı değildir: silinen/pasife alınan üyelikler elenir.
  async function summarizeMemberships(memberships) {
    const groupIds = Object.keys(memberships || {}).slice(0, MAX_GROUPS);
    if (!groupIds.length) return { groups: [], staleGroupIds: [] };

    const today = istanbulDateKey();
    const groupDocs = await UserGroup.find({ groupId: { $in: groupIds } }).lean();
    const foundIds = new Set(groupDocs.map(group => group.groupId));
    const staleGroupIds = groupIds.filter(groupId => !foundIds.has(groupId));

    const results = await Promise.all(groupDocs.map(async group => {
      try {
        const summary = await summarizeGroup(group, memberships[group.groupId], { today });
        if (!summary) staleGroupIds.push(group.groupId);
        return summary;
      } catch (error) {
        console.error(`Grup özeti alınamadı (${group.groupId}):`, error);
        return null;
      }
    }));

    return { groups: results.filter(Boolean), staleGroupIds };
  }

  return { readingSummaryService: { summarizeMemberships } };
}

module.exports = {
  MAX_GROUPS,
  createReadingSummaryService,
  currentStreak,
  summarizeMemberReadings
};
