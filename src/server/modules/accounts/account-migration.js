'use strict';

const { usernameKey } = require('./account-username');

const DEFAULT_PROFILE_IMAGE = '/images/default.png';

function objectIdDate(id) {
  try {
    return typeof id?.getTimestamp === 'function' ? id.getTimestamp() : null;
  } catch (_error) {
    return null;
  }
}

function uniqueUsername(base, takenKeys) {
  let suffix = 2;
  let candidate = `${base}_${suffix}`;
  while (takenKeys.has(usernameKey(candidate))) {
    suffix += 1;
    candidate = `${base}_${suffix}`;
  }
  return candidate;
}

// Eski grup üyelerinden (users_<groupId>) kişisel hesap planı çıkarır; veritabanına dokunmaz.
//   groups: [{ groupId, createdAt, users: [users_ dokümanı] }]
//   existingAccounts: [{ _id, usernameLower, groups: [{ groupId }] }]  (betik yeniden çalıştırılabilir)
// Kurallar:
//   - Her üyelik dokümanı ayrı bir hesaptır; hesap _id'si = doküman _id'si (okuma kayıtları değişmez).
//   - Kullanıcı adı büyük/küçük harf duyarsız tekildir; çakışmada en son giriş yapan adı korur,
//     diğerine "_2", "_3"… eklenir.
//   - Aynı _id iki grupta varsa (elle kopyalanmış aynı kişi) tek hesap olur, ikinci grup eklenir.
//   - Kullanıcı adı olmayan dokümana addan/kimlikten bir ad verilir.
function buildAccountMigrationPlan({ groups, existingAccounts = [], siteAdminGroupId = null }) {
  const accountsById = new Map();
  const takenKeys = new Set();
  existingAccounts.forEach(account => {
    accountsById.set(String(account._id), { existing: true, groups: new Set((account.groups || []).map(group => group.groupId)) });
    if (account.usernameLower) takenKeys.add(account.usernameLower);
  });

  const members = [];
  groups.forEach(group => {
    (group.users || []).forEach(user => members.push({ groupId: group.groupId, user }));
  });
  // Son giriş yapan önce: çakışan kullanıcı adını etkin kişi korur.
  members.sort((a, b) => {
    const left = String(a.user.lastLoginDate || '');
    const right = String(b.user.lastLoginDate || '');
    if (left !== right) return left < right ? 1 : -1;
    return String(a.user._id) < String(b.user._id) ? -1 : 1;
  });

  const accountsToInsert = [];
  const groupAdditions = [];
  const renamed = [];
  const sharedIds = [];
  const siteAdminIds = new Set();
  let withoutPassword = 0;

  members.forEach(({ groupId, user }) => {
    const id = String(user._id);
    const joinedAt = objectIdDate(user._id) || new Date();
    if (groupId === siteAdminGroupId && user.authority === 'admin') siteAdminIds.add(id);

    const known = accountsById.get(id);
    if (known) {
      if (!known.groups.has(groupId)) {
        known.groups.add(groupId);
        if (known.document) known.document.groups.push({ groupId, joinedAt });
        else groupAdditions.push({ accountId: id, groupId, joinedAt });
        if (!known.existing) sharedIds.push({ accountId: id, groupId });
      }
      return;
    }

    const original = typeof user.username === 'string' && user.username.trim()
      ? user.username.trim()
      : `okur${id.slice(-6)}`;
    let username = original;
    if (takenKeys.has(usernameKey(username))) {
      username = uniqueUsername(original, takenKeys);
      renamed.push({ accountId: id, groupId, from: original, to: username });
    } else if (!(typeof user.username === 'string' && user.username.trim())) {
      renamed.push({ accountId: id, groupId, from: null, to: username });
    }
    takenKeys.add(usernameKey(username));
    if (!user.userpassword) withoutPassword += 1;

    const document = {
      _id: user._id,
      username,
      usernameLower: usernameKey(username),
      passwordHash: typeof user.userpassword === 'string' && user.userpassword ? user.userpassword : null,
      name: (typeof user.name === 'string' && user.name.trim()) || username,
      profileImage: user.profileImage || DEFAULT_PROFILE_IMAGE,
      siteRole: null,
      groups: [{ groupId, joinedAt }],
      migratedFrom: { groupId },
      usernameChangedAt: null,
      usernamePending: false,
      lastLoginAt: null,
      createdAt: joinedAt
    };
    accountsToInsert.push(document);
    accountsById.set(id, { existing: false, groups: new Set([groupId]), document });
  });

  accountsToInsert.forEach(document => {
    if (siteAdminIds.has(String(document._id))) document.siteRole = 'admin';
  });

  return {
    accountsToInsert,
    groupAdditions,
    renamed,
    sharedIds,
    siteAdminIds: [...siteAdminIds],
    stats: {
      members: members.length,
      newAccounts: accountsToInsert.length,
      withoutPassword,
      neverLoggedIn: members.filter(({ user }) => !user.lastLoginDate).length
    }
  };
}

module.exports = {
  buildAccountMigrationPlan
};
