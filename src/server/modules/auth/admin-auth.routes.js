'use strict';

function registerAdminAuthRoutes(app, dependencies) {
  const {
    getGroupCollections,
    handleLoginStreak,
    requireSelfOrAdmin
  } = dependencies;

  // 3.5. GİRİŞ SERİSİ (grup üyeliği üzerinde)
  // ============================================================================
  // Giriş: POST /api/account/login (modules/accounts/account.routes.js).

  // Giriş serisi güncelleme endpoint'i
  app.post('/api/update-login-streak', requireSelfOrAdmin, async (req, res) => {
    try {
      const { userId, groupId } = req.body;

      // Users koleksiyonundan kullanıcıyı bul
      const { users } = getGroupCollections(groupId);

      const user = await users.findById(userId).lean();

      if (!user) {
        console.log(`❌ Kullanıcı bulunamadı: ${userId}`);
        return res.status(404).json({ error: 'Kullanıcı bulunamadı' });
      }

      // Giriş serisi hesapla
      const { user: updatedUser, streakIncreased } = await handleLoginStreak(user, groupId);
      res.json({
        success: true,
        loginStreak: updatedUser.loginStreak,
        lastLoginDate: updatedUser.lastLoginDate,
        streakIncreased: streakIncreased,
        name: updatedUser.name
      });
    } catch (error) {
      console.error('Giriş serisi güncelleme hatası:', error);
      res.status(500).json({ error: 'Server error' });
    }
  });

  // Add an initial admin if none exists (you can remove this after first run)

}

module.exports = {
  registerAdminAuthRoutes
};
