'use strict';

const { getContentCollection, isDatabaseNotReadyError, onDatabaseReady } = require('../content/content-db');
const { createBookService } = require('./book.service');
const { createBookSearchService } = require('./book-search.service');

// Güncellenen kitap içeriği önbellek süresi dolunca görünür.
// İstemci `contentVersion` değişince indirilmiş paketini yeniler.
const LIST_CACHE_CONTROL = 'public, max-age=300';
const SECTIONS_CACHE_CONTROL = 'public, max-age=600';
// Sunucu açıldıktan bu kadar sonra arama dizini hazırlanmaya başlar (açılıştaki işler önce biter).
const SEARCH_WARM_DELAY_MS = 5000;

function registerBookRoutes(app, {
  bookService = createBookService({ getCollection: getContentCollection }),
  bookSearchService = createBookSearchService({ getCollection: getContentCollection, bookService }),
  getBookMedia = async () => null
} = {}) {
  // İlk arama dizinin kurulmasını beklemesin: metinler sunucu açılınca belleğe alınır.
  onDatabaseReady(() => {
    setTimeout(() => bookSearchService.warm?.(), SEARCH_WARM_DELAY_MS).unref?.();
  });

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

  // Kitaplık › Ara: kitapların metninde arama (book-search.service.js). `/api/books/:slug`'tan önce
  // kaydedilir; "search" kitap adı sanılmasın.
  // ?q=<sorgu>&books=<slug,slug>&mode=all|exact|any&quotes=0|1&hats=0|1&similar=0|1&offset=<n>&limit=<0-30>&full=0|1
  // ya da ?warm=1
  app.get('/api/books/search', async (req, res) => {
    try {
      const { q, books, mode, quotes, hats, similar, offset, limit, full } = req.query;
      // `?warm=1`: arama ekranı açıldı; dizin arka planda hazırlanır, yanıt beklemez.
      if (req.query.warm === '1') {
        bookSearchService.warm();
        res.setHeader('Cache-Control', 'no-store');
        return res.status(204).end();
      }
      const result = await bookSearchService.search({
        q: typeof q === 'string' ? q : '',
        books: typeof books === 'string' ? books : '',
        mode, quotes, hats, similar, offset, limit, full
      });
      res.setHeader('Cache-Control', 'no-store');
      if (result.error) {
        const message = result.error === 'long' ? 'Arama metni çok uzun.' : 'En az iki harf yazın.';
        return res.status(400).json({ success: false, message });
      }
      return res.json({ success: true, ...result });
    } catch (error) {
      return respondWithFailure(res, error, 'Kitaplarda arama yapılırken hata:');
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

  // Bölümlerin sesli okuması ve ders videoları (book-media.service.js).
  app.get('/api/books/:slug/media', async (req, res) => {
    try {
      const media = await getBookMedia(req.params.slug);
      if (!media) return notFound(res);
      res.setHeader('Cache-Control', LIST_CACHE_CONTROL);
      return res.json({ success: true, media });
    } catch (error) {
      return respondWithFailure(res, error, 'Kitabın ses ve videoları yüklenirken hata:');
    }
  });

  // Uygulamanın internetsiz okuma için indirdiği tam kitap paketi (public/offline-worker.js saklar).
  // `X-Package-Size`: sıkıştırılmamış gövde boyutu; işçi indirme yüzdesini bununla hesaplar
  // (gzip'li yanıtta Content-Length sıkıştırılmış boyutu verir ya da hiç gelmez).
  app.get('/api/books/:slug/package', async (req, res) => {
    try {
      const body = await bookService.getPackageBody(req.params.slug);
      if (!body) return notFound(res);
      res.setHeader('Cache-Control', SECTIONS_CACHE_CONTROL);
      res.setHeader('X-Package-Size', String(body.size));
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.send(body.text);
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
