'use strict';

const { createArticleService } = require('./article.service');
const { getContentCollection, isDatabaseNotReadyError } = require('./content-db');

function getArticlesCollection() {
  return getContentCollection('articles');
}

function registerArticleRoutes(app, { articleService = createArticleService({ getCollection: getArticlesCollection }) } = {}) {
  function respondWithFailure(res, error, logMessage) {
    if (isDatabaseNotReadyError(error)) {
      return res.status(503).json({
        success: false,
        message: 'Veritabanı hazır değil, lütfen tekrar deneyin.'
      });
    }
    console.error(logMessage, error);
    return res.status(500).json({
      success: false,
      message: 'Makaleler yüklenemedi'
    });
  }

  // Sekme açılırken her kategorinin ilk birkaç makalesi tek istekte hazırlanır.
  app.get('/api/articles/preview', async (req, res) => {
    try {
      const preview = await articleService.listPreview(req.query.perCategory);
      res.setHeader('Cache-Control', 'public, max-age=60');
      return res.json({ success: true, ...preview });
    } catch (error) {
      return respondWithFailure(res, error, 'Makale önizlemeleri yüklenirken hata:');
    }
  });

  // Kategori listesinin üstündeki arama kutusu: başlık, kategori ve metinde Türkçe karakter duyarsız arar.
  app.get('/api/articles/search', async (req, res) => {
    try {
      const result = await articleService.searchArticles(req.query.q, { limit: req.query.limit });
      if (!result) {
        return res.status(400).json({
          success: false,
          message: 'Geçerli bir arama metni belirtin'
        });
      }
      res.setHeader('Cache-Control', 'public, max-age=60');
      return res.json({ success: true, ...result });
    } catch (error) {
      return respondWithFailure(res, error, 'Makale araması yapılırken hata:');
    }
  });

  // Kategori sayfası kalan makaleleri kaydırdıkça `offset` / `limit` ile ister.
  app.get('/api/articles', async (req, res) => {
    try {
      const page = await articleService.listCategoryPage(req.query.category, {
        offset: req.query.offset,
        limit: req.query.limit
      });
      if (!page) {
        return res.status(400).json({
          success: false,
          message: 'Geçerli bir makale kategorisi belirtin'
        });
      }
      res.setHeader('Cache-Control', 'public, max-age=60');
      return res.json({ success: true, ...page });
    } catch (error) {
      return respondWithFailure(res, error, 'Makaleler yüklenirken hata:');
    }
  });

  // Kitaplık'tan istenen internetsiz makale paketi.
  app.get('/api/articles/offline', async (_req, res) => {
    try {
      const bundle = await articleService.listOfflineArticles();
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.json({ success: true, ...bundle });
    } catch (error) {
      return respondWithFailure(res, error, 'İnternetsiz makale paketi hazırlanırken hata:');
    }
  });

  // Günün makalesi (`/kitaplik?makale=gunun-makalesi`): gün değişince yenisi gelsin diye yanıt her seferinde doğrulanır.
  app.get('/api/articles/daily', async (_req, res) => {
    try {
      const article = await articleService.getDailyArticle();
      if (!article) {
        return res.status(404).json({ success: false, message: 'Makale bulunamadı' });
      }
      res.setHeader('Cache-Control', 'no-cache');
      return res.json({ success: true, article });
    } catch (error) {
      return respondWithFailure(res, error, 'Günün makalesi yüklenirken hata:');
    }
  });

  // Okuma sayfası (`/kitaplik?makale=<slug>`). Sabit yollardan (preview, search, offline, daily) sonra kaydedilir.
  app.get('/api/articles/:key', async (req, res) => {
    try {
      const article = await articleService.getArticle(req.params.key);
      if (article === null) {
        return res.status(400).json({ success: false, message: 'Geçersiz makale adresi' });
      }
      if (!article) {
        return res.status(404).json({ success: false, message: 'Makale bulunamadı' });
      }
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.json({ success: true, article });
    } catch (error) {
      return respondWithFailure(res, error, 'Makale yüklenirken hata:');
    }
  });
}

function registerContentRoutes(app, options = {}) {
  registerArticleRoutes(app, options);
}

module.exports = {
  registerContentRoutes
};
