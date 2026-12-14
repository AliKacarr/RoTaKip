'use strict';

const { Account } = require('../accounts/account.models');
const { GroupInvitation } = require('../invitations/invitation.models');
const {
  deleteGroupUser,
  passivateGroupUser
} = require('./group-user-lifecycle.service');
const { USER_VISIBILITY_PASSIVE } = require('./user-visibility');

// Oturum yalnız hesap kimliğini taşır; gruptaki yetki her istekte üyelik dokümanından okunur.
// Bu yüzden üye çıkarılınca/pasife alınınca oturum temizliği gerekmez; çıkarılan üyelik hesabın
// grup dizininden düşürülür. Profil resmi hesabındır, gruptan çıkarılınca silinmez.
function removeGroupFromAccount(groupId, userId) {
  return Account.updateOne({ _id: userId }, { $pull: { groups: { groupId } } });
}

function deleteUserWithRelatedData({ groupId, user, users, readingStatuses, ceteleEntries, userFilter }) {
  return deleteGroupUser({
    user,
    userFilter,
    users,
    readingStatuses,
    ceteleEntries,
    invalidateSessions: userId => removeGroupFromAccount(groupId, userId),
    deleteInvites: userId => GroupInvitation.deleteMany({ groupId, accountId: String(userId) }),
    deleteProfileImage: () => Promise.resolve()
  });
}

function passivateUserWithAccessCleanup({ groupId, user, users, userFilter }) {
  return passivateGroupUser({
    user,
    userFilter,
    users,
    passiveVisibility: USER_VISIBILITY_PASSIVE,
    invalidateSessions: () => Promise.resolve(),
    deleteInvites: userId => GroupInvitation.deleteMany({ groupId, accountId: String(userId) })
  });
}

function logUserCleanupErrors(context, cleanupErrors) {
  for (const error of cleanupErrors) {
    console.error(`${context}:`, error);
  }
}

// Aynı grupta hızlıca yapılan yetki/görünürlük/silme işlemlerinin birlikte
// son aktif yöneticiyi ortadan kaldırmasını engellemek için sıraya al.
const groupUserMutationLocks = new Map();

async function acquireGroupUserMutationLock(groupId) {
  const previousMutation = groupUserMutationLocks.get(groupId) || Promise.resolve();
  let releaseCurrentMutation;
  const currentMutation = new Promise(resolve => {
    releaseCurrentMutation = resolve;
  });
  groupUserMutationLocks.set(groupId, currentMutation);
  await previousMutation.catch(() => {});

  let released = false;
  return () => {
    if (released) return;
    released = true;
    releaseCurrentMutation();
    if (groupUserMutationLocks.get(groupId) === currentMutation) {
      groupUserMutationLocks.delete(groupId);
    }
  };
}



module.exports = {
  acquireGroupUserMutationLock,
  deleteUserWithRelatedData,
  logUserCleanupErrors,
  passivateUserWithAccessCleanup
};
