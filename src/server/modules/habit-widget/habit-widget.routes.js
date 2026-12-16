'use strict';

const { requireSameOrigin } = require('../../middleware/same-origin');

// Android "Alışkanlıklarım" aracının uçları (habit-widget.service.js).
// - Kurulum (uygulamanın oturum çereziyle, araç ayar ekranından): GET /api/habit-widget/groups,
//   POST /api/habit-widget/tokens { groupId } → { token }.
// - Araç (Authorization: Bearer <token>; çerez yok): GET /api/habit-widget/state,
//   PUT /api/habit-widget/entry { date, values } (kısmi, çetele kaydıyla aynı biçim),
//   DELETE /api/habit-widget/token (çıkışta / araç kaldırılınca).
function registerHabitWidgetRoutes(app, dependencies) {
  const { habitWidgetService, requireAccount } = dependencies;

  function bearerToken(req) {
    const header = String(req.get('authorization') || '');
    return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  }

  async function requireWidgetToken(req, res, next) {
    try {
      const auth = await habitWidgetService.authenticate(bearerToken(req));
      if (auth.code) {
        const error = auth.code === 'NOT_MEMBER' ? 'Bu grubun üyesi değilsiniz' : 'Araç için yeniden giriş gerekli';
        return res.status(401).json({ code: auth.code, error });
      }
      req.widget = auth;
      next();
    } catch (error) {
      next(error);
    }
  }

  app.get('/api/habit-widget/groups', requireAccount, async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json({ groups: await habitWidgetService.listGroups(req.account) });
    } catch (error) {
      console.error('Araç grupları alınamadı:', error);
      res.status(500).json({ error: 'Gruplar alınamadı' });
    }
  });

  app.post('/api/habit-widget/tokens', requireSameOrigin, requireAccount, async (req, res) => {
    try {
      const result = await habitWidgetService.issueToken({
        accountId: req.auth.accountId,
        groupId: String(req.body?.groupId || '')
      });
      if (result.error) return res.status(result.status).json({ code: result.code, error: result.error });
      res.setHeader('Cache-Control', 'no-store');
      res.json({ token: result.token, group: result.group });
    } catch (error) {
      console.error('Araç anahtarı oluşturulamadı:', error);
      res.status(500).json({ error: 'Araç anahtarı oluşturulamadı' });
    }
  });

  app.get('/api/habit-widget/state', requireWidgetToken, async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json(await habitWidgetService.getState({ group: req.widget.group, accountId: req.widget.accountId }));
    } catch (error) {
      console.error('Araç verisi alınamadı:', error);
      res.status(500).json({ error: 'Alışkanlıklar alınamadı' });
    }
  });

  app.put('/api/habit-widget/entry', requireWidgetToken, async (req, res) => {
    try {
      const result = await habitWidgetService.saveEntry({
        ...req.widget,
        date: req.body?.date,
        values: req.body?.values
      });
      if (result.error) return res.status(result.status).json({ code: result.code, error: result.error });
      res.setHeader('Cache-Control', 'no-store');
      res.json({ success: true, state: result.state });
    } catch (error) {
      console.error('Araçtan gelen çetele kaydedilemedi:', error);
      res.status(500).json({ error: 'Kaydedilemedi' });
    }
  });

  app.delete('/api/habit-widget/token', async (req, res) => {
    try {
      await habitWidgetService.revokeToken(bearerToken(req));
      res.json({ success: true });
    } catch (error) {
      console.error('Araç anahtarı silinemedi:', error);
      res.status(500).json({ error: 'Araç anahtarı silinemedi' });
    }
  });
}

module.exports = {
  registerHabitWidgetRoutes
};
