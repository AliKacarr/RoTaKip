'use strict';

const { getContentCollection, isDatabaseNotReadyError } = require('./content-db');
const { createVideoService } = require('./video.service');
const { createVideoSearchService } = require('./video-search.service');

const FEED_CACHE_CONTROL = 'public, max-age=60';
const CHANNEL_CACHE_CONTROL = 'public, max-age=600';
const DETAIL_CACHE_CONTROL = 'public, max-age=300';
const SEARCH_CACHE_CONTROL = 'public, max-age=60';

function registerVideoRoutes(app, {
  videoService = createVideoService({ getCollection: getContentCollection }),
  videoSearchService = createVideoSearchService({ getCollection: getContentCollection })
} = {}) {
  function respondWithFailure(res, error, logMessage) {
    res.setHeader('Cache-Control', 'no-store');
    if (isDatabaseNotReadyError(error)) {
      return res.status(503).json({
        success: false,
        message: 'Veritabanı hazır değil, lütfen tekrar deneyin.'
      });
    }
    console.error(logMessage, error);
    return res.status(500).json({
      success: false,
      message: 'Videolar yüklenemedi'
    });
  }

  // Sekme açılırken (veya başka sekmede ısınırken) kanallar + ilk videolar + ilk shorts'lar.
  app.get('/api/videos/home', async (req, res) => {
    try {
      const home = await videoService.getHome({ exclude: req.query.exclude, include: req.query.include });
      res.setHeader('Cache-Control', FEED_CACHE_CONTROL);
      return res.json({ success: true, ...home });
    } catch (error) {
      return respondWithFailure(res, error, 'Video ana akışı yüklenirken hata:');
    }
  });

  // Kaydırdıkça sonraki sayfalar: `before` bir önceki yanıtın `nextCursor` değeridir;
  // `channel` seçilen kanal(lar)a süzer (kanal seçimi; virgülle birden fazla), `exclude` önerilmeyen kanalları dışarıda bırakır,
  // `include` abone olunan kanallardır (sayfanın çoğu onlardan gelir). `sort` (yeni | populer | eski) yalnız kanal seçiliyken geçerlidir.
  app.get('/api/videos/feed', async (req, res) => {
    try {
      const page = await videoService.listFeed({
        type: req.query.type,
        channel: req.query.channel,
        sort: req.query.sort,
        exclude: req.query.exclude,
        include: req.query.include,
        before: req.query.before,
        limit: req.query.limit
      });
      if (!page) {
        res.setHeader('Cache-Control', 'no-store');
        return res.status(400).json({
          success: false,
          message: 'Geçersiz video akışı isteği'
        });
      }
      res.setHeader('Cache-Control', FEED_CACHE_CONTROL);
      return res.json({ success: true, ...page });
    } catch (error) {
      return respondWithFailure(res, error, 'Video akışı yüklenirken hata:');
    }
  });

  app.get('/api/videos/channels', async (_req, res) => {
    try {
      const channels = await videoService.listChannels();
      res.setHeader('Cache-Control', CHANNEL_CACHE_CONTROL);
      return res.json({ success: true, channels });
    } catch (error) {
      return respondWithFailure(res, error, 'Video kanalları yüklenirken hata:');
    }
  });

  function respondWithSearch(res, result) {
    if (!result) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(400).json({ success: false, message: 'Geçersiz arama isteği' });
    }
    res.setHeader('Cache-Control', SEARCH_CACHE_CONTROL);
    return res.json({ success: true, ...result });
  }

  // Arama sonuçları: `q` sorgu, `type` tumu | video | shorts, `offset` sayfa başlangıcı, `exclude` önerilmeyen
  // kanallar; `exact=1` yazım düzeltmesini kapatır ("Bunu arayın"). `/api/videos/:videoId`'den önce kayıtlıdır.
  app.get('/api/videos/search', async (req, res) => {
    try {
      const result = await videoSearchService.search({
        q: req.query.q,
        type: req.query.type,
        offset: req.query.offset,
        limit: req.query.limit,
        exclude: req.query.exclude,
        exact: req.query.exact === '1'
      });
      return respondWithSearch(res, result);
    } catch (error) {
      return respondWithFailure(res, error, 'Video araması yapılırken hata:');
    }
  });

  // Yazarken öneriler (en çok 10).
  app.get('/api/videos/search/suggest', async (req, res) => {
    try {
      return respondWithSearch(res, await videoSearchService.suggest({ q: req.query.q, exclude: req.query.exclude }));
    } catch (error) {
      return respondWithFailure(res, error, 'Video arama önerileri hazırlanırken hata:');
    }
  });

  app.get('/api/videos/:videoId', async (req, res) => {
    try {
      const detail = await videoService.getVideoDetail(req.params.videoId);
      if (!detail) {
        res.setHeader('Cache-Control', 'no-store');
        return res.status(400).json({ success: false, message: 'Geçersiz video kimliği' });
      }
      if (!detail.video) {
        res.setHeader('Cache-Control', 'no-store');
        return res.status(404).json({ success: false, message: 'Video bulunamadı' });
      }
      res.setHeader('Cache-Control', DETAIL_CACHE_CONTROL);
      return res.json({ success: true, ...detail });
    } catch (error) {
      return respondWithFailure(res, error, 'Video ayrıntısı yüklenirken hata:');
    }
  });
}

module.exports = {
  registerVideoRoutes
};
