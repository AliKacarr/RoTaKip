'use strict';

// Hesap işlemlerinde (giriş, kayıt, şifre…) başka bir siteden gönderilen istekleri reddeder.
// Tarayıcı Origin başlığını POST/PUT/DELETE isteklerinde gönderir; başlık yoksa (eski tarayıcı,
// sunucudan sunucuya istek) çerez zaten sameSite=lax olduğu için istek geçer.
function requireSameOrigin(req, res, next) {
  const origin = req.get('origin');
  if (!origin) return next();
  try {
    if (new URL(origin).host === req.get('host')) return next();
  } catch (_error) {
    // Geçersiz Origin başlığı reddedilir.
  }
  return res.status(403).json({ error: 'Geçersiz istek kaynağı' });
}

module.exports = {
  requireSameOrigin
};
