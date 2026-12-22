'use strict';

const { istanbulDateKey, istanbulYesterdayKey } = require('../../shared/date-time');

// Hesabın tek giriş serisi (gruplardan bağımsız). Sayfam açıldığında günde bir kez sayılır:
// dün de sayıldıysa seri bir artar, arada gün kaçtıysa (ya da ilk kez) 1'den başlar.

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

function createAccountStreakService({ Account }) {
  // Bugünü hesabın serisine işler. Koşullu güncelleme (okunan loginStreakDate hâlâ aynıysa) sayesinde
  // aynı anda gelen iki istek seriyi iki kez artırmaz; yarışı kaybeden istek güncel değeri döndürür.
  async function recordDailyVisit(accountId, now = new Date()) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const account = await Account.findById(accountId).select('loginStreak loginStreakDate').lean();
      if (!account) return null;
      const next = nextLoginStreak(account, now);
      if (!next.isNewDay) return { loginStreak: next.loginStreak, isNewDay: false, streakIncreased: false };
      const result = await Account.updateOne(
        { _id: accountId, loginStreakDate: account.loginStreakDate ?? null },
        { $set: { loginStreak: next.loginStreak, loginStreakDate: next.today } }
      );
      if (result.modifiedCount || result.matchedCount) {
        return { loginStreak: next.loginStreak, isNewDay: true, streakIncreased: next.loginStreak > 1 };
      }
    }
    const account = await Account.findById(accountId).select('loginStreak loginStreakDate').lean();
    return account ? { loginStreak: currentLoginStreak(account, now), isNewDay: false, streakIncreased: false } : null;
  }

  return { accountStreakService: { recordDailyVisit } };
}

module.exports = {
  createAccountStreakService,
  currentLoginStreak,
  nextLoginStreak
};
