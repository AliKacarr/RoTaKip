'use strict';

const { requireSameOrigin } = require('../../middleware/same-origin');
const { ACCOUNT_DATA_LIMITS, AccountData } = require('./account.models');

// Hesaba eşitlenen kişisel veri (shared/account-sync.js): istemcinin localStorage'da tuttuğu
// biçim olduğu gibi, anahtar başına tek doküman olarak saklanır. Böylece çerezler silinse ya da
// uygulama yeniden kurulsa da kişi girince abonelikleri, beğenileri, geçmişi ve kaydettikleri geri gelir.
// Çakışmada son yazan kazanır (anahtar başına); ilk girişte cihazdaki veri istemcide birleştirilir.
function registerAccountDataRoutes(app, { requireAccount }) {
  app.get('/api/me/data', requireAccount, async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const docs = await AccountData.find({ accountId: String(req.account._id) }).lean();
      const items = {};
      docs.forEach(doc => {
        if (Object.hasOwn(ACCOUNT_DATA_LIMITS, doc.key)) {
          items[doc.key] = { data: doc.data, updatedAt: doc.updatedAt };
        }
      });
      res.json({ items });
    } catch (error) {
      console.error('Hesap verisi alınamadı:', error);
      res.status(500).json({ error: 'Hesap verisi alınamadı' });
    }
  });

  app.put('/api/me/data/:key', requireSameOrigin, requireAccount, async (req, res) => {
    try {
      const { key } = req.params;
      if (!Object.hasOwn(ACCOUNT_DATA_LIMITS, key)) return res.status(400).json({ error: 'Geçersiz veri anahtarı' });
      const data = req.body?.data;
      if (data === undefined || (data !== null && typeof data !== 'object')) {
        return res.status(400).json({ error: 'Geçersiz veri' });
      }
      if (Buffer.byteLength(JSON.stringify(data), 'utf8') > ACCOUNT_DATA_LIMITS[key]) {
        return res.status(413).json({ error: 'Veri çok büyük' });
      }
      const updatedAt = new Date();
      await AccountData.updateOne(
        { accountId: String(req.account._id), key },
        { $set: { data, updatedAt } },
        { upsert: true }
      );
      res.json({ success: true, updatedAt });
    } catch (error) {
      console.error('Hesap verisi kaydedilemedi:', error);
      res.status(500).json({ error: 'Hesap verisi kaydedilemedi' });
    }
  });
}

module.exports = {
  registerAccountDataRoutes
};
