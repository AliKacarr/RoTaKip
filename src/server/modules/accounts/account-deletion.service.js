'use strict';

const { HabitWidgetToken } = require('../habit-widget/habit-widget.models');
const { AccountData } = require('./account.models');
const { AccountError } = require('./account.service');

// Hesap silme (Sayfam › Ayarlar › Hesabımı sil). Hesabın tüm üyelikleri, okuma ve çetele kayıtları,
// bekleyen istekleri/davetleri, oturumları ve profil resmi silinir. Kişi bir grubun tek aktif
// yöneticisiyse ve grupta başka üye varsa silme engellenir (önce yöneticiliği devretmelidir);
// tek üyesi kendisi olan grup onunla birlikte silinir.
function createAccountDeletion(dependencies) {
  const {
    Account,
    GroupInvitation,
    JoinRequest,
    UserGroup,
    accountService,
    acquireGroupUserMutationLock,
    activeAdminQuery,
    deleteFromDropboxByUrl,
    deleteGroupDropboxImages,
    deleteUserWithRelatedData,
    dropGroupCollections,
    getGroupCollections,
    invitationService,
    isActiveUser,
    isDropboxHostedUrl
  } = dependencies;

  // Silmeden önce: hangi grupta yönetici devri gerekir, hangi grup tamamen silinecek?
  async function planDeletion(account) {
    const blockers = [];
    const groupsToDelete = [];
    const memberships = [];
    for (const { groupId } of account.groups || []) {
      const group = await UserGroup.findOne({ groupId }).lean();
      if (!group) continue;
      const { users } = getGroupCollections(groupId);
      const member = await users.findById(account._id).lean();
      if (!member) continue;
      const otherMembers = await users.countDocuments({ _id: { $ne: account._id } });
      if (otherMembers === 0) {
        groupsToDelete.push(group);
        continue;
      }
      if (member.authority === 'admin' && isActiveUser(member)) {
        const otherActiveAdmins = await users.countDocuments({ ...activeAdminQuery(), _id: { $ne: account._id } });
        if (otherActiveAdmins === 0) {
          blockers.push({ groupId, groupName: group.groupName });
          continue;
        }
      }
      memberships.push({ groupId, member });
    }
    return { blockers, groupsToDelete, memberships };
  }

  async function deleteAccount(account) {
    const { blockers, groupsToDelete, memberships } = await planDeletion(account);
    if (blockers.length) {
      const names = blockers.map(item => `"${item.groupName}"`).join(', ');
      const error = new AccountError(
        'ADMIN_TRANSFER_REQUIRED',
        `${names} grubunun tek yöneticisisiniz. Hesabınızı silmeden önce başka bir üyeyi yönetici yapın.`,
        409
      );
      error.groups = blockers;
      throw error;
    }

    const cleanupErrors = [];
    for (const { groupId, member } of memberships) {
      const release = await acquireGroupUserMutationLock(groupId);
      try {
        const { users, readingStatuses, ceteleEntries } = getGroupCollections(groupId);
        const result = await deleteUserWithRelatedData({ groupId, user: member, users, readingStatuses, ceteleEntries });
        cleanupErrors.push(...(result.cleanupErrors || []));
      } finally {
        release();
      }
    }
    for (const group of groupsToDelete) {
      try {
        await deleteGroupDropboxImages(group, []);
        await dropGroupCollections(group.groupId);
        await UserGroup.deleteOne({ groupId: group.groupId });
        await Account.updateMany({ 'groups.groupId': group.groupId }, { $pull: { groups: { groupId: group.groupId } } });
        await invitationService.cleanupGroup(group.groupId);
      } catch (error) {
        cleanupErrors.push(error);
      }
    }

    const accountId = String(account._id);
    const results = await Promise.allSettled([
      JoinRequest.deleteMany({ accountId }),
      AccountData.deleteMany({ accountId }),
      HabitWidgetToken.deleteMany({ accountId }),
      GroupInvitation.deleteMany({ accountId }),
      accountService.invalidateAccountSessions(accountId),
      isDropboxHostedUrl(account.profileImage) ? deleteFromDropboxByUrl(account.profileImage) : Promise.resolve()
    ]);
    results.filter(result => result.status === 'rejected').forEach(result => cleanupErrors.push(result.reason));
    await Account.deleteOne({ _id: account._id });

    return {
      deletedGroups: groupsToDelete.map(group => group.groupId),
      leftGroups: memberships.map(item => item.groupId),
      cleanupErrors
    };
  }

  return { planDeletion, deleteAccount };
}

module.exports = {
  createAccountDeletion
};
