'use strict';

const { getContentCollection, isDatabaseNotReadyError } = require('./content-db');
const { createVideoCommentService } = require('./video-comment.service');

// Servis sonucundaki `reason` → HTTP durumu ve kullanıcıya gösterilen Türkçe ileti.
const FAILURES = {
  INVALID: [400, 'Geçersiz yorum isteği'],
  EMPTY: [400, 'Yorum boş olamaz'],
  TOO_LONG: [400, 'Yorum en fazla 1000 karakter olabilir'],
  INVALID_NAME: [400, 'Ad 2–30 karakter olmalı; harf, rakam, boşluk, nokta, alt çizgi ve tire içerebilir'],
  UNAUTHORIZED: [401, 'Yorum kimliğiniz bulunamadı'],
  FORBIDDEN: [403, 'Yalnız kendi yorumunuzu düzenleyebilir ya da silebilirsiniz'],
  OWN_COMMENT: [400, 'Kendi yorumunuzu bildiremezsiniz'],
  DISABLED: [403, 'Bu videoda yorumlar kapalı'],
  NOT_FOUND: [404, 'Yorum ya da video bulunamadı'],
  PARENT_NOT_FOUND: [404, 'Yanıt verilen yorum bulunamadı']
};

const passThrough = (_req, _res, next) => next();

// Yazar anahtarı yalnız başlıkta taşınır (adreste ya da gövdede değil; kayıtlara düşmesin).
function readToken(req) {
  const value = req.headers?.['x-comment-token'];
  return typeof value === 'string' ? value : null;
}

function registerVideoCommentRoutes(app, {
  videoCommentService = createVideoCommentService({ getCollection: getContentCollection }),
  videoCommentLimiter = passThrough,
  videoCommentReactionLimiter = passThrough,
  videoCommentAuthorLimiter = passThrough
} = {}) {
  function respondWithFailure(res, error, logMessage) {
    res.setHeader('Cache-Control', 'no-store');
    if (isDatabaseNotReadyError(error)) {
      return res.status(503).json({ success: false, message: 'Veritabanı hazır değil, lütfen tekrar deneyin.' });
    }
    console.error(logMessage, error);
    return res.status(500).json({ success: false, message: 'Yorum işlemi tamamlanamadı' });
  }

  function respond(res, result, successStatus = 200) {
    res.setHeader('Cache-Control', 'no-store');
    if (!result.ok) {
      const [status, message] = FAILURES[result.reason] || FAILURES.INVALID;
      return res.status(status).json({ success: false, message, reason: result.reason });
    }
    const body = { ...result };
    delete body.ok;
    delete body.reason;
    return res.status(successStatus).json({ success: true, ...body });
  }

  app.get('/api/videos/:videoId/comments', async (req, res) => {
    try {
      const result = await videoCommentService.listComments(req.params.videoId, { token: readToken(req) });
      res.setHeader('Cache-Control', 'no-store');
      if (!result) return res.status(400).json({ success: false, message: 'Geçersiz video kimliği' });
      if (!result.found) return res.status(404).json({ success: false, message: 'Video bulunamadı' });
      const body = { ...result };
      delete body.found;
      return res.json({ success: true, ...body });
    } catch (error) {
      return respondWithFailure(res, error, 'Video yorumları yüklenirken hata:');
    }
  });

  app.post('/api/videos/:videoId/comments', videoCommentLimiter, async (req, res) => {
    try {
      const result = await videoCommentService.createComment({
        videoId: req.params.videoId,
        text: req.body?.text,
        parentId: typeof req.body?.parentId === 'string' ? req.body.parentId : null,
        name: typeof req.body?.name === 'string' ? req.body.name : null,
        token: readToken(req)
      });
      return respond(res, result, 201);
    } catch (error) {
      return respondWithFailure(res, error, 'Video yorumu kaydedilirken hata:');
    }
  });

  app.put('/api/videos/:videoId/comments/:commentId/reaction', videoCommentReactionLimiter, async (req, res) => {
    try {
      const result = await videoCommentService.setReaction({
        videoId: req.params.videoId,
        commentId: req.params.commentId,
        value: req.body?.value,
        token: readToken(req)
      });
      return respond(res, result);
    } catch (error) {
      return respondWithFailure(res, error, 'Yorum tepkisi kaydedilirken hata:');
    }
  });

  app.put('/api/videos/:videoId/comments/:commentId', videoCommentLimiter, async (req, res) => {
    try {
      const result = await videoCommentService.editComment({
        videoId: req.params.videoId,
        commentId: req.params.commentId,
        text: req.body?.text,
        token: readToken(req)
      });
      return respond(res, result);
    } catch (error) {
      return respondWithFailure(res, error, 'Video yorumu düzenlenirken hata:');
    }
  });

  app.post('/api/videos/:videoId/comments/:commentId/report', videoCommentReactionLimiter, async (req, res) => {
    try {
      const result = await videoCommentService.reportComment({
        videoId: req.params.videoId,
        commentId: req.params.commentId,
        reason: typeof req.body?.reason === 'string' ? req.body.reason : 'diger',
        token: readToken(req)
      });
      return respond(res, result);
    } catch (error) {
      return respondWithFailure(res, error, 'Video yorumu bildirilirken hata:');
    }
  });

  app.delete('/api/videos/:videoId/comments/:commentId', async (req, res) => {
    try {
      const result = await videoCommentService.deleteComment({
        videoId: req.params.videoId,
        commentId: req.params.commentId,
        token: readToken(req)
      });
      return respond(res, result);
    } catch (error) {
      return respondWithFailure(res, error, 'Video yorumu silinirken hata:');
    }
  });

  app.post('/api/video-comments/author', videoCommentAuthorLimiter, async (req, res) => {
    try {
      const result = await videoCommentService.createAuthor({
        name: typeof req.body?.name === 'string' ? req.body.name : null
      });
      return respond(res, result, 201);
    } catch (error) {
      return respondWithFailure(res, error, 'Yorum yazarı oluşturulurken hata:');
    }
  });

  app.put('/api/video-comments/author', videoCommentAuthorLimiter, async (req, res) => {
    try {
      const result = await videoCommentService.renameAuthor({ token: readToken(req), name: req.body?.name });
      return respond(res, result);
    } catch (error) {
      return respondWithFailure(res, error, 'Yorum yazarı güncellenirken hata:');
    }
  });
}

module.exports = {
  registerVideoCommentRoutes
};
