'use strict';

const { getGroupCollections } = require('../groups/group.models');
const { istanbulDateKey } = require('../../shared/date-time');

// Üyenin grubu açtığı günü kaydeder (Yönetim > üyeler "son giriş"). Giriş serisi grupta değil
// hesapta tutulur (modules/accounts/account-streak.service.js); burada yalnız tarih güncellenir.
async function recordGroupVisit(groupId, userId) {
  const today = istanbulDateKey();
  const { users } = getGroupCollections(groupId);
  const result = await users.updateOne(
    { _id: userId, lastLoginDate: { $ne: today } },
    { $set: { lastLoginDate: today } }
  );
  if (!result.matchedCount && !(await users.exists({ _id: userId }))) return null;
  return { lastLoginDate: today };
}

module.exports = {
  recordGroupVisit
};
