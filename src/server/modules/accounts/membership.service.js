'use strict';

const mongoose = require('mongoose');

const { AccountError } = require('./account.service');

// Üyeliği değiştiren tek yer: users_<groupId> dokümanı (yetki, aktiflik; _id = hesap _id) ile
// accounts.groups dizini birlikte güncellenir. Sıra: eklemede önce üyelik dokümanı, sonra dizin;
// çıkarmada önce doküman, sonra dizin. Arada kalan bir hata dizinde fazlalık bırakabilir;
// okuyan taraf (Sayfam, /api/auth/memberships) üyelik dokümanını doğrular ve fazlalığı temizler.
function createMembershipService({
  Account,
  MAX_ACCOUNT_GROUPS,
  USER_VISIBILITY_ACTIVE,
  getGroupCollections,
  isActiveUser
}) {
  function toObjectId(accountId) {
    const id = String(accountId || '');
    return mongoose.Types.ObjectId.isValid(id) ? new mongoose.Types.ObjectId(id) : null;
  }

  // Hesabın bu gruptaki üyelik dokümanı (yoksa null). Aktiflik kontrolü çağırana kalır.
  async function getMembership(groupId, accountId, fields = '_id authority visibility') {
    const id = toObjectId(accountId);
    if (!id) return null;
    return getGroupCollections(groupId).users.findById(id).select(fields).lean();
  }

  async function getActiveMembership(groupId, accountId) {
    const member = await getMembership(groupId, accountId);
    return member && isActiveUser(member) ? member : null;
  }

  async function addAccountGroup(accountId, groupId, joinedAt = new Date()) {
    await Account.updateOne(
      { _id: accountId, 'groups.groupId': { $ne: groupId } },
      { $push: { groups: { groupId, joinedAt } } }
    );
  }

  async function removeAccountGroup(accountId, groupId) {
    const id = toObjectId(accountId);
    if (!id) return;
    await Account.updateOne({ _id: id }, { $pull: { groups: { groupId } } });
  }

  async function removeGroupFromAllAccounts(groupId) {
    await Account.updateMany({ 'groups.groupId': groupId }, { $pull: { groups: { groupId } } });
  }

  // Hesabı gruba üye yapar. Daha önce pasife alınmış ya da ayrılmış (doküman duruyorsa) üyelik
  // yeniden aktifleşir ve okuma geçmişi geri gelir; yetki yalnız yeni üyelikte `authority` olur.
  async function addMember(groupId, account, { authority = 'member', extraFields = {} } = {}) {
    if (!account?._id) throw new AccountError('ACCOUNT_NOT_FOUND', 'Hesap bulunamadı', 404);
    const alreadyListed = (account.groups || []).some(group => group.groupId === groupId);
    if (!alreadyListed && (account.groups || []).length >= MAX_ACCOUNT_GROUPS) {
      throw new AccountError('GROUP_LIMIT', `En fazla ${MAX_ACCOUNT_GROUPS} gruba üye olabilirsiniz`, 409);
    }

    const { users } = getGroupCollections(groupId);
    const joinedAt = new Date();
    const copies = {
      name: account.name || account.username,
      profileImage: account.profileImage || '/images/default.png',
      username: account.username,
      visibility: USER_VISIBILITY_ACTIVE
    };
    const update = {
      $set: copies,
      $setOnInsert: {
        authority,
        joinedAt,
        loginStreak: 0,
        lastLoginDate: null,
        ...extraFields
      }
    };

    let member;
    try {
      member = await users.findOneAndUpdate({ _id: account._id }, update, {
        upsert: true,
        returnDocument: 'after'
      }).lean();
    } catch (error) {
      // Grubun eski (göç edilmemiş) bir kaydı aynı kullanıcı adını tutuyorsa kopya yazılmadan eklenir.
      if (error?.code !== 11000) throw error;
      delete update.$set.username;
      member = await users.findOneAndUpdate({ _id: account._id }, update, {
        upsert: true,
        returnDocument: 'after'
      }).lean();
    }

    await addAccountGroup(account._id, groupId, member.joinedAt || joinedAt);
    return member;
  }

  return {
    membershipService: {
      addAccountGroup,
      addMember,
      getActiveMembership,
      getMembership,
      removeAccountGroup,
      removeGroupFromAllAccounts
    }
  };
}

module.exports = {
  createMembershipService
};
