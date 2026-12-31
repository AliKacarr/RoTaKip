'use strict';

const {
  isTefekkurImageCategory,
  isTefekkurTextCategory
} = require('./tefekkur.service');

function registerTefekkurRoutes(app, {
  getKirklar,
  getNurOverview,
  getTefekkurPodcast,
  ilahiReportLimiter,
  ilahiSuggestionLimiter,
  listNurVideos,
  listTefekkurBroadcasts,
  listTefekkurIlahiler,
  listTefekkurImages,
  listTefekkurRadios,
  listTefekkurTexts,
  reportTefekkurIlahi,
  submitTefekkurIlahiOnerisi
}) {
  app.get('/api/tefekkur/texts/:category', async (req, res) => {
    const { category } = req.params;
    if (!isTefekkurTextCategory(category)) {
      return res.status(404).json({ success: false, message: 'Bölüm bulunamadı' });
    }
    try {
      const items = await listTefekkurTexts(category);
      res.setHeader('Cache-Control', 'public, max-age=600');
      return res.json({ success: true, category, items });
    } catch (error) {
      console.error(`Tefekkür metinleri (${category}) yüklenemedi:`, error);
      return res.status(500).json({ success: false, message: 'İçerik yüklenemedi' });
    }
  });

  app.get('/api/tefekkur/images/:category', async (req, res) => {
    const { category } = req.params;
    if (!isTefekkurImageCategory(category)) {
      return res.status(404).json({ success: false, message: 'Bölüm bulunamadı' });
    }
    try {
      const items = await listTefekkurImages(category);
      res.setHeader('Cache-Control', 'public, max-age=600');
      return res.json({ success: true, category, items });
    } catch (error) {
      console.error(`Tefekkür görselleri (${category}) yüklenemedi:`, error);
      return res.status(500).json({ success: false, message: 'Görseller yüklenemedi' });
    }
  });

  app.get('/api/tefekkur/radios', (req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.json({ success: true, radios: listTefekkurRadios() });
  });

  app.get('/api/tefekkur/ilahiler', async (req, res) => {
    try {
      const items = await listTefekkurIlahiler();
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.json({ success: true, items });
    } catch (error) {
      console.error('Tefekkür ilahileri yüklenemedi:', error);
      return res.status(500).json({ success: false, message: 'İlahiler yüklenemedi' });
    }
  });

  // Yanıt, seri sayfasının öteki verileriyle (public/video-serileri.json) aynı biçimdedir.
  app.get('/api/tefekkur/podcast', async (req, res) => {
    try {
      const podcast = await getTefekkurPodcast();
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.json({ success: true, seriler: { podcast } });
    } catch (error) {
      console.error('Podcast bölümleri yüklenemedi:', error);
      return res.status(500).json({ success: false, message: 'Bölümler yüklenemedi' });
    }
  });

  // 40'lar: üç serinin bölümleri, podcast ile aynı biçimde.
  app.get('/api/tefekkur/40lar', async (req, res) => {
    try {
      const seriler = await getKirklar();
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.json({ success: true, seriler });
    } catch (error) {
      console.error('40\'lar bölümleri yüklenemedi:', error);
      return res.status(500).json({ success: false, message: 'Bölümler yüklenemedi' });
    }
  });

  // Mekke ve Medine'nin canlı yayınları; kimlikler yayın yenilenince değişir.
  app.get('/api/tefekkur/canli', async (req, res) => {
    try {
      const yayinlar = await listTefekkurBroadcasts();
      res.setHeader('Cache-Control', 'public, max-age=60');
      return res.json({ success: true, yayinlar });
    } catch (error) {
      console.error('Canlı yayınlar yüklenemedi:', error);
      return res.status(500).json({ success: false, message: 'Yayınlar yüklenemedi' });
    }
  });

  // Nur Penceresi: kategoriler ve bir kategorinin ya da aramanın videoları.
  app.get('/api/tefekkur/nur-penceresi', async (req, res) => {
    try {
      const overview = await getNurOverview();
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.json({ success: true, ...overview });
    } catch (error) {
      console.error('Nur Penceresi kategorileri yüklenemedi:', error);
      return res.status(500).json({ success: false, message: 'Videolar yüklenemedi' });
    }
  });

  app.get('/api/tefekkur/nur-penceresi/videolar', async (req, res) => {
    const text = name => (typeof req.query[name] === 'string' ? req.query[name] : '');
    try {
      const result = await listNurVideos({
        kategori: text('kategori'),
        suz: text('suz'),
        ara: text('ara'),
        video: text('video'),
        offset: text('offset')
      });
      if (!result) return res.status(400).json({ success: false, message: 'Kategori ya da arama geçersiz' });
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.json({ success: true, ...result });
    } catch (error) {
      console.error('Nur Penceresi videoları yüklenemedi:', error);
      return res.status(500).json({ success: false, message: 'Videolar yüklenemedi' });
    }
  });

  app.post('/api/tefekkur/ilahi-onerileri', ilahiSuggestionLimiter, async (req, res) => {
    try {
      const result = await submitTefekkurIlahiOnerisi(req.body?.url);
      if (!result.ok) {
        return res.status(400).json({ success: false, message: 'Geçerli bir YouTube bağlantısı girin' });
      }
      // `existing`: ilahi zaten listede olduğundan öneri kaydedilmedi.
      return res.json({ success: true, existing: result.existing === true });
    } catch (error) {
      console.error('Tefekkür ilahi önerisi kaydedilemedi:', error);
      return res.status(500).json({ success: false, message: 'Öneri gönderilemedi' });
    }
  });

  app.post('/api/tefekkur/ilahi-bildirimleri', ilahiReportLimiter, async (req, res) => {
    try {
      const result = await reportTefekkurIlahi(req.body?.videoId, req.body?.reason);
      if (!result.ok) {
        return res.status(400).json({ success: false, message: 'Bildirim gönderilemedi' });
      }
      return res.json({ success: true });
    } catch (error) {
      console.error('Tefekkür ilahi bildirimi kaydedilemedi:', error);
      return res.status(500).json({ success: false, message: 'Bildirim gönderilemedi' });
    }
  });
}

module.exports = {
  registerTefekkurRoutes
};
