'use strict';

function registerAdminAuthRoutes(app, dependencies) {
  const {
    recordGroupVisit,
    requireSelfOrAdmin
  } = dependencies;

  // GRUP ZİYARETİ (grup üyeliği üzerinde)
  // ============================================================================
  // Giriş: POST /api/account/login (modules/accounts/account.routes.js).
  // Giriş serisi hesaptadır: POST /api/account/login-streak (Sayfam).

  // Üyenin grubu en son açtığı gün (Yönetim'deki "son giriş" bilgisi).
  app.post('/api/record-group-visit', requireSelfOrAdmin, async (req, res) => {
    try {
      const { userId, groupId } = req.body;
      const result = await recordGroupVisit(groupId, userId);
      if (!result) return res.status(404).json({ error: 'Kullanıcı bulunamadı' });
      res.json({ success: true, ...result });
    } catch (error) {
      console.error('Grup ziyareti kaydedilemedi:', error);
      res.status(500).json({ error: 'Server error' });
    }
  });
}

module.exports = {
  registerAdminAuthRoutes
};
