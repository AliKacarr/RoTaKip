'use strict';

const { istanbulDateKey, istanbulYesterdayKey, shiftDateKey } = require('../../shared/date-time');

// Hesabın tek giriş serisi (gruplardan bağımsız). Sayfam açıldığında günde bir kez sayılır:
// dün de sayıldıysa seri bir artar, arada gün kaçtıysa (ya da ilk kez) 1'den başlar.
// Ayrıca en uzun seri ve son sayılan günler (Zinciri Kırma panelindeki son 7 gün) tutulur.

const LOGIN_DAYS_MAX = 14;
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

// Seri dün ya da bugün sayılmadıysa artık kopmuştur; gösterimde 0 olur.
function currentLoginStreak(account, now = new Date()) {
  const date = account?.loginStreakDate;
  if (date !== istanbulDateKey(now) && date !== istanbulYesterdayKey(now)) return 0;
  return Math.max(0, Number(account.loginStreak) || 0);
}

function nextLoginStreak(account, now = new Date()) {
  const today = istanbulDateKey(now);
  if (account?.loginStreakDate === today) {
    return { loginStreak: Math.max(1, Number(account.loginStreak) || 0), today, isNewDay: false };
  }
  const continues = account?.loginStreakDate === istanbulYesterdayKey(now);
  return {
    loginStreak: continues ? (Number(account.loginStreak) || 0) + 1 : 1,
    today,
    isNewDay: true
  };
}

// Sayılan günler: kayıtlı liste + son serinin günleri (alan eklenmeden önceki hesaplarda liste boştur;
// son serinin günleri loginStreakDate'ten geriye kesin bilinir). Eskiden yeniye, en fazla 14 gün.
function loginDayList(account) {
  const days = new Set((Array.isArray(account?.loginDays) ? account.loginDays : []).filter(day => DATE_KEY.test(day)));
  const last = account?.loginStreakDate;
  if (typeof last === 'string' && DATE_KEY.test(last)) {
    const count = Math.min(LOGIN_DAYS_MAX, Math.max(0, Number(account.loginStreak) || 0));
    for (let offset = 0; offset < count; offset += 1) days.add(shiftDateKey(last, -offset));
  }
  return Array.from(days).sort().slice(-LOGIN_DAYS_MAX);
}

// İstemciye dönen giriş serisi özeti.
function loginStreakSummary(account, now = new Date()) {
  const loginStreak = currentLoginStreak(account, now);
  return {
    loginStreak,
    longestLoginStreak: Math.max(loginStreak, Number(account?.loginStreak) || 0, Number(account?.longestLoginStreak) || 0),
    loginDays: loginDayList(account),
    today: istanbulDateKey(now)
  };
}

function createAccountStreakService({ Account }) {
  const FIELDS = 'loginStreak loginStreakDate longestLoginStreak loginDays';

  // Bugünü hesabın serisine işler. Koşullu güncelleme (okunan loginStreakDate hâlâ aynıysa) sayesinde
  // aynı anda gelen iki istek seriyi iki kez artırmaz; yarışı kaybeden istek güncel değeri döndürür.
  async function recordDailyVisit(accountId, now = new Date()) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const account = await Account.findById(accountId).select(FIELDS).lean();
      if (!account) return null;
      const next = nextLoginStreak(account, now);
      if (!next.isNewDay) return { ...loginStreakSummary(account, now), isNewDay: false, streakIncreased: false };
      const updated = {
        ...account,
        loginStreak: next.loginStreak,
        loginStreakDate: next.today,
        longestLoginStreak: Math.max(next.loginStreak, Number(account.loginStreak) || 0, Number(account.longestLoginStreak) || 0),
        loginDays: [...loginDayList(account), next.today].slice(-LOGIN_DAYS_MAX)
      };
      const result = await Account.updateOne(
        { _id: accountId, loginStreakDate: account.loginStreakDate ?? null },
        { $set: {
          loginStreak: updated.loginStreak,
          loginStreakDate: updated.loginStreakDate,
          longestLoginStreak: updated.longestLoginStreak,
          loginDays: updated.loginDays
        } }
      );
      if (result.modifiedCount || result.matchedCount) {
        return { ...loginStreakSummary(updated, now), isNewDay: true, streakIncreased: next.loginStreak > 1 };
      }
    }
    const account = await Account.findById(accountId).select(FIELDS).lean();
    return account ? { ...loginStreakSummary(account, now), isNewDay: false, streakIncreased: false } : null;
  }

  return { accountStreakService: { recordDailyVisit } };
}

module.exports = {
  LOGIN_DAYS_MAX,
  createAccountStreakService,
  currentLoginStreak,
  loginDayList,
  loginStreakSummary,
  nextLoginStreak
};
