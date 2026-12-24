'use strict';

const { rateLimit } = require('express-rate-limit');

function createRateLimiter(windowMs, limit, message, body = { error: message }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: body
  });
}

const loginLimiter = createRateLimiter(
  15 * 60 * 1000,
  20,
  'Çok fazla giriş denemesi yaptınız. Lütfen daha sonra tekrar deneyin.'
);
const accountCreationLimiter = createRateLimiter(
  60 * 60 * 1000,
  10,
  'Çok fazla kayıt isteği gönderdiniz. Lütfen daha sonra tekrar deneyin.'
);
// Davet kodu 8 karakterdir; tahmin denemelerini yavaşlatmak için sıkı tutulur.
const inviteCodeLimiter = createRateLimiter(
  15 * 60 * 1000,
  20,
  'Çok fazla davet kodu denediniz. Lütfen biraz bekleyip tekrar deneyin.'
);
const publicLogLimiter = createRateLimiter(
  60 * 1000,
  60,
  'Çok fazla istek gönderdiniz.'
);
const imageProxyLimiter = createRateLimiter(
  60 * 1000,
  60,
  'Çok fazla görsel isteği gönderdiniz.'
);

// Konum çözümleme her çağrıda üçüncü taraf bir servise gider; kotayı korumak için sıkı tutulur.
// Tesbihat istemcisi hata metnini "message" alanından okuduğu için yanıt gövdesi buna uyar.
const locationLookupMessage = 'Çok fazla konum isteği gönderdiniz. Lütfen biraz bekleyip tekrar deneyin.';
const locationLookupLimiter = createRateLimiter(
  60 * 1000,
  10,
  locationLookupMessage,
  { success: false, message: locationLookupMessage }
);

const ilahiSuggestionMessage = 'Çok fazla öneri gönderdiniz. Lütfen daha sonra tekrar deneyin.';
const ilahiSuggestionLimiter = createRateLimiter(
  60 * 60 * 1000,
  10,
  ilahiSuggestionMessage,
  { success: false, message: ilahiSuggestionMessage }
);

const ilahiReportMessage = 'Çok fazla bildirim gönderdiniz. Lütfen daha sonra tekrar deneyin.';
const ilahiReportLimiter = createRateLimiter(
  60 * 60 * 1000,
  20,
  ilahiReportMessage,
  { success: false, message: ilahiReportMessage }
);

// Video yorumları girişsiz (takma adla) yazılır; kötüye kullanımı yavaşlatmak için IP başına sınırlanır.
function createJsonLimiter(windowMs, limit, message) {
  return createRateLimiter(windowMs, limit, message, { success: false, message });
}

const videoCommentLimiter = createJsonLimiter(
  15 * 60 * 1000,
  20,
  'Çok fazla yorum gönderdiniz. Lütfen biraz bekleyip tekrar deneyin.'
);
const videoCommentReactionLimiter = createJsonLimiter(
  60 * 1000,
  60,
  'Çok hızlı beğeniyorsunuz. Lütfen biraz bekleyip tekrar deneyin.'
);
const videoCommentAuthorLimiter = createJsonLimiter(
  60 * 60 * 1000,
  10,
  'Çok fazla istek gönderdiniz. Lütfen daha sonra tekrar deneyin.'
);

module.exports = {
  accountCreationLimiter,
  ilahiReportLimiter,
  ilahiSuggestionLimiter,
  imageProxyLimiter,
  inviteCodeLimiter,
  locationLookupLimiter,
  loginLimiter,
  publicLogLimiter,
  videoCommentAuthorLimiter,
  videoCommentLimiter,
  videoCommentReactionLimiter
};
