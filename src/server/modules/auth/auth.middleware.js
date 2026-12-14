'use strict';

const {
  normalizeUserVisibility
} = require('../users/user-visibility');

// Oturum yalnız `req.session.accountId` taşır (tek kişisel hesap). Gruptaki yetki her istekte
// users_<groupId> dokümanından okunur; yetki değişince ya da üye çıkarılınca oturum temizliği
// gerekmez. Hesap sisteminden önce açılmış oturumlar (`session.memberships`) ilk istekte
// dönüştürülür: tek grubu olan oturum o grubun hesabıyla açık kalır, birden çok grubu olan
// oturum (artık ayrı ayrı hesaplar) yeniden giriş ister.
function createAuthMiddleware(dependencies) {
  const {
    JoinRequest,
    SITE_ACTIVITY_ADMIN_GROUP_ID,
    UserGroup,
    accountService,
    getAuthGroupId,
    isSafeGroupId,
    membershipService
  } = dependencies;

  function saveSession(req) {
    return new Promise((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
  }

  function regenerateSession(req) {
    return new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
  }

  function destroySession(req) {
    return new Promise((resolve, reject) => req.session.destroy(error => error ? reject(error) : resolve()));
  }

  async function upgradeLegacySession(req) {
    const legacyMemberships = req.session?.memberships;
    if (!legacyMemberships || typeof legacyMemberships !== 'object') return null;
    const entries = Object.values(legacyMemberships).filter(entry => entry && entry.userId);
    delete req.session.memberships;
    delete req.session.joinClaims;
    if (entries.length === 1) {
      const account = await accountService.findAccountById(entries[0].userId);
      if (account) req.session.accountId = String(account._id);
    }
    await saveSession(req);
    return req.session.accountId || null;
  }

  // Oturumdaki hesap kimliği (dönüştürme dahil); yoksa null. Hesabın varlığını doğrulamaz.
  async function resolveSessionAccountId(req) {
    if (!req.session) return null;
    if (typeof req.session.accountId === 'string' && req.session.accountId) return req.session.accountId;
    return upgradeLegacySession(req);
  }

  // Oturumdaki hesap (silinmişse oturumdan düşürülür).
  async function getSessionAccount(req) {
    const accountId = await resolveSessionAccountId(req);
    if (!accountId) return null;
    const account = await accountService.findAccountById(accountId);
    if (!account) {
      delete req.session.accountId;
      await saveSession(req);
      return null;
    }
    return account;
  }

  // Girişte oturum yenilenir (session fixation).
  async function signInSession(req, account) {
    await regenerateSession(req);
    req.session.accountId = String(account._id);
    await saveSession(req);
    await accountService.recordAccountLogin(account._id).catch(error =>
      console.error('Son giriş zamanı kaydedilemedi:', error)
    );
  }

  async function signOutSession(req) {
    await destroySession(req);
  }

  async function requireAccount(req, res, next) {
    try {
      const account = await getSessionAccount(req);
      if (!account) {
        return res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Bu işlem için giriş yapmalısınız' });
      }
      req.account = account;
      req.auth = { accountId: String(account._id), userId: String(account._id) };
      next();
    } catch (error) {
      next(error);
    }
  }

  // Oturumdaki hesabın bu gruptaki aktif üyeliği; yoksa null.
  async function getRequestMembership(req, groupId) {
    if (!isSafeGroupId(groupId)) return null;
    const accountId = await resolveSessionAccountId(req);
    if (!accountId) return null;
    const member = await membershipService.getActiveMembership(groupId, accountId);
    if (!member) return null;
    return {
      userId: accountId,
      accountId,
      authority: member.authority,
      visibility: normalizeUserVisibility(member.visibility)
    };
  }

  // Eski istemci 401'i "misafir" olarak işler; üye olmayan hesap da 401 alır (code ile ayrılır).
  async function requireGroupAuth(req, res, next) {
    const groupId = getAuthGroupId(req);
    try {
      const accountId = await resolveSessionAccountId(req);
      if (!accountId) {
        return res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Bu işlem için giriş yapmalısınız' });
      }
      const membership = await getRequestMembership(req, groupId);
      if (!membership) {
        return res.status(401).json({ code: 'NOT_MEMBER', error: 'Bu grubun üyesi değilsiniz' });
      }
      req.auth = { groupId, ...membership };
      next();
    } catch (error) {
      next(error);
    }
  }

  function requireGroupAdmin(req, res, next) {
    return requireGroupAuth(req, res, () => {
      if (req.auth.authority !== 'admin') {
        return res.status(403).json({ error: 'Bu işlem için yönetici yetkisi gerekli' });
      }
      next();
    });
  }

  // Site yönetimi: hesabın siteRole'ü admin ya da (göç sırasında atanana kadar) site yönetici
  // grubunda aktif yönetici olmak.
  async function requireSiteActivityAdmin(req, res, next) {
    const deny = (status, error) => (req.path === '/admin.html'
      ? res.redirect('/')
      : res.status(status).json({ error }));
    try {
      const account = await getSessionAccount(req);
      if (!account) return deny(401, 'Bu işlem için giriş yapmalısınız');
      let allowed = account.siteRole === 'admin';
      if (!allowed) {
        const membership = await getRequestMembership(req, SITE_ACTIVITY_ADMIN_GROUP_ID);
        allowed = membership?.authority === 'admin';
      }
      if (!allowed) return deny(403, 'Bu işlem için site yöneticisi olmalısınız');
      req.account = account;
      req.auth = {
        groupId: SITE_ACTIVITY_ADMIN_GROUP_ID,
        accountId: String(account._id),
        userId: String(account._id),
        authority: 'admin'
      };
      next();
    } catch (error) {
      next(error);
    }
  }

  function requireSelfOrAdmin(req, res, next) {
    return requireGroupAuth(req, res, () => {
      const targetUserId = String(req.params?.userId || req.body?.userId || req.body?.id || '');
      if (req.auth.authority !== 'admin' && targetUserId !== String(req.auth.userId)) {
        return res.status(403).json({ error: 'Yalnızca kendi hesabınızı değiştirebilirsiniz' });
      }
      next();
    });
  }

  function requireSelf(req, res, next) {
    return requireGroupAuth(req, res, () => {
      const targetUserId = String(req.params?.userId || req.body?.userId || req.body?.id || '');
      if (!targetUserId || targetUserId !== String(req.auth.userId)) {
        return res.status(403).json({ error: 'Yalnızca kendi hesabınızı değiştirebilirsiniz' });
      }
      next();
    });
  }

  async function requireJoinRequestAdmin(req, res, next) {
    try {
      const joinRequest = await JoinRequest.findById(req.params.requestId).lean();
      if (!joinRequest) return res.status(404).json({ error: 'Katılma isteği bulunamadı' });
      const membership = await getRequestMembership(req, joinRequest.groupId);
      if (!membership || membership.authority !== 'admin') {
        return res.status(403).json({ error: 'Bu işlem için yönetici yetkisi gerekli' });
      }
      req.joinRequest = joinRequest;
      req.auth = { groupId: joinRequest.groupId, ...membership };
      next();
    } catch (error) {
      next(error);
    }
  }

  async function requireReadableGroup(req, res, next) {
    try {
      const groupId = getAuthGroupId(req);
      const group = await UserGroup.findOne({ groupId }).lean();
      if (!group) return res.status(404).json({ error: 'Grup bulunamadı' });
      if (group.visibility === 'private') {
        const membership = await getRequestMembership(req, groupId);
        if (!membership) {
          return res.status(401).json({ error: 'Bu grubu görüntülemek için giriş yapmalısınız' });
        }
      }
      req.group = group;
      next();
    } catch (error) {
      next(error);
    }
  }

  function safeUser(user, includePrivate = false) {
    const result = {
      _id: user._id,
      name: user.name,
      profileImage: user.profileImage,
      authority: user.authority,
      visibility: normalizeUserVisibility(user.visibility),
      loginStreak: user.loginStreak,
      lastLoginDate: user.lastLoginDate,
      lastCongratulatedLeague: user.lastCongratulatedLeague,
      readingGoal: user.readingGoal ?? null
    };
    if (includePrivate) {
      result.username = user.username;
    }
    return result;
  }

  return {
    getRequestMembership,
    getSessionAccount,
    requireAccount,
    requireGroupAdmin,
    requireGroupAuth,
    requireJoinRequestAdmin,
    requireReadableGroup,
    requireSelf,
    requireSelfOrAdmin,
    requireSiteActivityAdmin,
    resolveSessionAccountId,
    safeUser,
    saveSession,
    signInSession,
    signOutSession
  };
}

module.exports = {
  createAuthMiddleware
};
