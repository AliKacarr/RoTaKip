'use strict';

/*
 * Sayfam › İstatistiklerim için üyelik özeti (GET /api/my-groups/summary).
 * Hesabın her aktif grubu için: kişinin bugünkü durumu, son 7 ve 30 gün, güncel/en uzun seri, bu ayki ve
 * tüm zamanlardaki miktar, okunan gün ve grubun bugünkü katılımı. Birimler (sayfa/dakika) gruptan gruba
 * değiştiği için miktarlar toplanmaz; gruplar arası tek ortak sayı "okunan gün"dür (`overall`).
 * Hesaplar saf fonksiyonlardır (birim testli); servis yalnız sorguları toplar.
 */

const mongoose = require('mongoose');

const MAX_GROUPS = 30;
const WEEK_DAYS = 7;
const RECENT_DAYS = 30;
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

function longestStreak(readDates, shiftDateKey) {
  const sorted = Array.from(readDates).sort();
  let best = 0;
  let run = 0;
  let previous = null;
  sorted.forEach(date => {
    run = previous && shiftDateKey(previous, 1) === date ? run + 1 : 1;
    best = Math.max(best, run);
    previous = date;
  });
  return best;
}

function daysBack(count, today, shiftDateKey, mapDay) {
  const list = [];
  for (let offset = count - 1; offset >= 0; offset--) list.push(mapDay(shiftDateKey(today, -offset)));
  return list;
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

  const readDates = Array.from(statusByDate.keys()).filter(date => statusByDate.get(date) === 'okudum');
  const month = today.slice(0, 7);
  let monthAmount = 0;
  let totalAmount = 0;
  amountByDate.forEach((amount, date) => {
    totalAmount += amount;
    if (date.startsWith(month)) monthAmount += amount;
  });
  const firstDate = Array.from(statusByDate.keys()).sort()[0] || null;

  return {
    status: statusByDate.get(today) || '',
    amount: amountByDate.has(today) ? amountByDate.get(today) : null,
    week: daysBack(WEEK_DAYS, today, shiftDateKey, date => ({ date, status: statusByDate.get(date) || '' })),
    recent: daysBack(RECENT_DAYS, today, shiftDateKey, date => ({
      date,
      status: statusByDate.get(date) || '',
      amount: amountByDate.has(date) ? amountByDate.get(date) : null
    })),
    streak: currentStreak(statusByDate, today, shiftDateKey),
    // Bugünkü işarete bağlı olmayan seri (dünden geriye); istemci anında işaretlemede kullanır.
    previousStreak: currentStreak(statusByDate, shiftDateKey(today, -1), shiftDateKey),
    longestStreak: longestStreak(readDates, shiftDateKey),
    readDays: readDates.length,
    monthAmount,
    totalAmount,
    firstDate,
    readDates
  };
}

// Gruplar arası ortak sayılar: herhangi bir grupta okunan gün ve bu günlerin serisi.
function summarizeOverall(readDateLists, { today, shiftDateKey }) {
  const statusByDate = new Map();
  readDateLists.forEach(list => list.forEach(date => statusByDate.set(date, 'okudum')));
  return {
    readDays: statusByDate.size,
    streak: currentStreak(statusByDate, today, shiftDateKey),
    longestStreak: longestStreak(statusByDate.keys(), shiftDateKey)
  };
}

function createReadingSummaryService({
  activeUserQuery,
  getCeteleConfig,
  getGroupCollections,
  isActiveUser,
  istanbulDateKey,
  normalizeAmountType,
  normalizeReadingEditPolicy,
  shiftDateKey,
  UserGroup
}) {
  async function summarizeGroup(group, membership, { today }) {
    const memberId = String(membership.userId || '');
    const { users, readingStatuses } = getGroupCollections(group.groupId);
    const user = mongoose.Types.ObjectId.isValid(memberId)
      ? await users.findById(memberId).select('_id authority visibility').lean()
      : null;
    if (!user || !isActiveUser(user)) return null;

    const activeUsers = await users.find(activeUserQuery()).select('_id').lean();
    const activeIds = activeUsers.map(item => String(item._id));
    const records = await readingStatuses.find({ userId: memberId })
      .select('date status amount -_id').lean();
    const readToday = await readingStatuses.countDocuments({ userId: { $in: activeIds }, date: today, status: 'okudum' });

    // İstatistikler grubun okuma alışkanlığı (ilk açık alışkanlık) içindir; adı kartta gösterilir.
    const { fields, readField } = getCeteleConfig(group);
    const habitName = fields.find(field => field.key === readField)?.label || '';

    return {
      groupId: group.groupId,
      groupName: group.groupName,
      habitName,
      groupImage: group.groupImage || null,
      authority: user.authority,
      amountType: normalizeAmountType(group.amountType),
      readingEditPolicy: normalizeReadingEditPolicy(group.readingEditPolicy),
      memberCount: activeIds.length,
      readToday,
      me: summarizeMemberReadings(records, { today, shiftDateKey }),
      userId: memberId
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

    const groups = results.filter(Boolean);
    const overall = summarizeOverall(groups.map(item => item.me.readDates), { today, shiftDateKey });
    // Tarih listeleri yalnız ortak hesap içindir; yanıta girmez.
    groups.forEach(item => { delete item.me.readDates; });
    return { groups, staleGroupIds, today, overall };
  }

  return { readingSummaryService: { summarizeMemberships } };
}

module.exports = {
  MAX_GROUPS,
  RECENT_DAYS,
  createReadingSummaryService,
  currentStreak,
  longestStreak,
  summarizeMemberReadings,
  summarizeOverall
};
