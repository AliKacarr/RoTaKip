'use strict';

// Grup sayfası ve grup dizini için hesap/üyelik uçları (eski istemcinin yanıt biçimi korunur).
// Hesabın kendisi: modules/accounts/account.routes.js (/api/account/*).
function registerAuthRoutes(app, dependencies) {
  const {
    UserGroup,
    activeUserQuery,
    getGroupCollections,
    getSessionAccount,
    groupMonthStatsService,
    isActiveUser,
    isProduction,
    membershipService,
    normalizeAmountType,
    normalizeInactiveMemberAction,
    normalizeReadingEditPolicy,
    requireGroupAuth,
    safeUser,
    sessionCookieName,
    signOutSession
  } = dependencies;

  // Grup dizinindeki "Gruplarım": hesabın aktif üyelikleri.
  app.get('/api/auth/memberships', async (req, res) => {
    try {
      const account = await getSessionAccount(req);
      const groupIds = (account?.groups || []).map(group => group.groupId);
      if (!groupIds.length) return res.json({ memberships: [] });

      const groups = await UserGroup.find({ groupId: { $in: groupIds } }).lean();
      const result = await Promise.all(groups.map(async group => {
        const { users } = getGroupCollections(group.groupId);
        const user = await users.findById(account._id).select('_id authority visibility').lean();
        if (!user || !isActiveUser(user)) return null;

        // Grup dizini kartındaki "bu ay" bilgisi; hesaplanamazsa kart onsuz çizilir.
        let monthStats = null;
        try {
          monthStats = groupMonthStatsService
            ? await groupMonthStatsService.getGroupMonthStats(group.groupId)
            : null;
        } catch (error) {
          console.error(`Grup aylık özeti alınamadı (${group.groupId}):`, error);
        }

        return {
          groupId: group.groupId,
          userId: String(account._id),
          authority: user.authority,
          groupName: group.groupName,
          description: group.description,
          groupImage: group.groupImage,
          visibility: group.visibility,
          amountType: normalizeAmountType(group.amountType),
          readingEditPolicy: normalizeReadingEditPolicy(group.readingEditPolicy),
          autoMarkUnread: group.autoMarkUnread,
          inactiveMemberAction: normalizeInactiveMemberAction(group.inactiveMemberAction),
          memberCount: await users.countDocuments(activeUserQuery()),
          monthStats
        };
      }));

      // Silinmiş grup dizinde kalmışsa temizlenir.
      const foundIds = new Set(groups.map(group => group.groupId));
      await Promise.all(groupIds.filter(groupId => !foundIds.has(groupId)).map(groupId =>
        membershipService.removeAccountGroup(account._id, groupId).catch(() => {})
      ));

      res.json({ memberships: result.filter(Boolean) });
    } catch (error) {
      console.error('Oturum grupları alınamadı:', error);
      res.status(500).json({ error: 'Oturum bilgileri alınamadı' });
    }
  });

  app.get('/api/auth/me/:groupId', requireGroupAuth, async (req, res) => {
    try {
      const { groupId } = req.params;
      const group = await UserGroup.findOne({ groupId }).lean();
      if (!group) return res.status(404).json({ error: 'Grup bulunamadı' });

      const { users } = getGroupCollections(groupId);
      const [user, account] = await Promise.all([
        users.findById(req.auth.accountId).lean(),
        getSessionAccount(req)
      ]);
      if (!user || !isActiveUser(user) || !account) {
        return res.status(401).json({ code: 'NOT_MEMBER', error: 'Oturum kullanıcısı bulunamadı' });
      }

      res.json({
        user: {
          ...safeUser(user, true),
          // Kimlik bilgileri hesaptan gelir (gruptaki kopya eskimiş olabilir).
          name: account.name || user.name,
          profileImage: account.profileImage || user.profileImage,
          username: account.username
        },
        group: {
          ...group,
          amountType: normalizeAmountType(group.amountType),
          readingEditPolicy: normalizeReadingEditPolicy(group.readingEditPolicy),
          inactiveMemberAction: normalizeInactiveMemberAction(group.inactiveMemberAction)
        }
      });
    } catch (error) {
      console.error('Oturum doğrulanamadı:', error);
      res.status(500).json({ error: 'Oturum doğrulanamadı' });
    }
  });

  // Tek hesap olduğu için gruptan "çıkış" hesabın oturumunu kapatır.
  app.post('/api/auth/logout/:groupId', async (req, res) => {
    try {
      await signOutSession(req);
      res.clearCookie(sessionCookieName, { httpOnly: true, sameSite: 'lax', secure: isProduction, path: '/' });
      res.json({ success: true });
    } catch (error) {
      console.error('Oturum kapatılamadı:', error);
      res.status(500).json({ error: 'Oturum kapatılamadı' });
    }
  });
}

module.exports = {
  registerAuthRoutes
};
