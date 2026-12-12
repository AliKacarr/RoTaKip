'use strict';

const { getGoogleClientId, verifyGoogleIdToken } = require('../../integrations/google/google-id-token');

// Google ile giriş denemesi: şimdilik yalnızca token'ı doğrulayıp Google'ın
// döndürdüğü bilgileri gösterir. Oturum açmaz, veritabanına yazmaz.
function registerGoogleAuthRoutes(app, { loginLimiter }) {
  // Web istemci kimliği gizli değildir; Google butonu ve uygulamadaki eklenti bunu kullanır.
  app.get('/api/auth/google/config', (req, res) => {
    const clientId = getGoogleClientId();
    if (!clientId) return res.status(503).json({ success: false, error: 'GOOGLE_CLIENT_ID tanımlı değil' });
    res.json({ success: true, clientId });
  });

  app.post('/api/auth/google/verify', loginLimiter, async (req, res) => {
    const credential = typeof req.body?.credential === 'string' ? req.body.credential : '';
    if (!credential) return res.status(400).json({ success: false, error: 'credential eksik' });

    try {
      const claims = await verifyGoogleIdToken(credential);
      res.json({ success: true, claims });
    } catch (error) {
      res.status(401).json({ success: false, error: `Token doğrulanamadı: ${error.message}` });
    }
  });
}

module.exports = { registerGoogleAuthRoutes };
