'use strict';

const { getContentCollection, isDatabaseNotReadyError } = require('../content/content-db');
const { createBookService } = require('./book.service');

// Güncellenen kitap içeriği önbellek süresi dolunca görünür.
// İstemci `contentVersion` değişince indirilmiş paketini yeniler.
const LIST_CACHE_CONTROL = 'public, max-age=300';
const SECTIONS_CACHE_CONTROL = 'public, max-age=600';

function registerBookRoutes(app, {
  bookService = createBookService({ getCollection: getContentCollection })
} = {}) {
  function respondWithFailure(res, error, logMessage) {
    res.setHeader('Cache-Control', 'no-store');
    if (isDatabaseNotReadyError(error)) {
      return res.status(503).json({ success: false, message: 'Veritabanı hazır değil, lütfen tekrar deneyin.' });
    }
    console.error(logMessage, error);
    return res.status(500).json({ success: false, message: 'Kitap yüklenemedi' });
  }

  function notFound(res) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(404).json({ success: false, message: 'Kitap ya da bölüm bulunamadı' });
  }

  // Kitaplık listesi için künye özeti.
  app.get('/api/books', async (_req, res) => {
    try {
      const books = await bookService.listBooks();
      res.setHeader('Cache-Control', LIST_CACHE_CONTROL);
      return res.json({ success: true, books });
    } catch (error) {
      return respondWithFailure(res, error, 'Kitap listesi yüklenirken hata:');
    }
  });

  // Tüm Risale kitapları aynı çevrimdışı sözlüğü kullanır.
  app.get('/api/books/glossary/risale', async (_req, res) => {
    try {
      const glossary = await bookService.getRisaleGlossary();
      if (!glossary) {
        res.setHeader('Cache-Control', 'no-store');
        return res.status(404).json({ success: false, message: 'Risale-i Nur lügati bulunamadı.' });
      }
      res.setHeader('Cache-Control', LIST_CACHE_CONTROL);
      return res.json({ success: true, ...glossary });
    } catch (error) {
      return respondWithFailure(res, error, 'Risale-i Nur lügati yüklenirken hata:');
    }
  });

  // Kitabın künyesi ve içindekileri.
  app.get('/api/books/:slug', async (req, res) => {
    try {
      const book = await bookService.getBook(req.params.slug);
      if (!book) return notFound(res);
      res.setHeader('Cache-Control', LIST_CACHE_CONTROL);
      return res.json({ success: true, book });
    } catch (error) {
      return respondWithFailure(res, error, 'Kitap yüklenirken hata:');
    }
  });

  // Uygulamanın internetsiz okuma için indirdiği tam kitap paketi (public/offline-worker.js saklar).
  // `X-Package-Size`: sıkıştırılmamış gövde boyutu; işçi indirme yüzdesini bununla hesaplar
  // (gzip'li yanıtta Content-Length sıkıştırılmış boyutu verir ya da hiç gelmez).
  app.get('/api/books/:slug/package', async (req, res) => {
    try {
      const bookPackage = await bookService.getPackage(req.params.slug);
      if (!bookPackage) return notFound(res);
      const body = JSON.stringify({ success: true, ...bookPackage });
      res.setHeader('Cache-Control', SECTIONS_CACHE_CONTROL);
      res.setHeader('X-Package-Size', String(Buffer.byteLength(body)));
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.send(body);
    } catch (error) {
      return respondWithFailure(res, error, 'Kitap paketi hazırlanırken hata:');
    }
  });

  app.get('/api/books/:slug/tafsir/:sure/:ayah', async (req, res) => {
    try {
      const { slug, sure, ayah } = req.params;
      const tafsir = await bookService.getTafsir(slug, sure, ayah);
      if (tafsir?.error === 'invalid') {
        res.setHeader('Cache-Control', 'no-store');
        return res.status(400).json({ success: false, message: 'Geçersiz sure veya ayet numarası' });
      }
      if (!tafsir) return notFound(res);
      res.setHeader('Cache-Control', SECTIONS_CACHE_CONTROL);
      return res.json({ success: true, tafsir });
    } catch (error) {
      return respondWithFailure(res, error, 'Ayet tefsiri yüklenirken hata:');
    }
  });

  // Ardışık bölümler (Kur'an'da sure, Risale'de sayfa): ?from=<ilk>&count=<1–20>.
  app.get('/api/books/:slug/sections', async (req, res) => {
    try {
      const result = await bookService.getSections(req.params.slug, {
        from: req.query.from,
        count: req.query.count
      });
      if (result?.error === 'invalid') {
        res.setHeader('Cache-Control', 'no-store');
        return res.status(400).json({ success: false, message: 'Geçersiz bölüm isteği' });
      }
      if (!result) return notFound(res);
      res.setHeader('Cache-Control', SECTIONS_CACHE_CONTROL);
      return res.json({ success: true, ...result });
    } catch (error) {
      return respondWithFailure(res, error, 'Kitap bölümleri yüklenirken hata:');
    }
  });
}

module.exports = { registerBookRoutes };
