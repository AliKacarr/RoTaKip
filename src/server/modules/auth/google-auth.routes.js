'use strict';

const { requireSameOrigin } = require('../../middleware/same-origin');
const { getGoogleClientId, verifyGoogleIdToken } = require('../../integrations/google/google-id-token');
const { AccountError, publicAccount } = require('../accounts/account.service');

// Google ile giriş. Hesap Google'ın değişmez kimliğiyle (`sub`) bulunur, e-postayla değil.
// İlk girişte hesap açılır: kullanıcı adı e-postadan türetilir ve kişi onaylayana kadar
// `usernamePending` true kalır. Girişli bir hesap `intent: 'link'` ile Google'ını bağlar.
function registerGoogleAuthRoutes(app, dependencies) {
  const {
    Account,
    accountCreationLimiter,
    accountService,
    getSessionAccount,
    loginLimiter,
    signInSession
  } = dependencies;

  // Web istemci kimliği gizli değildir; Google butonu ve uygulamadaki eklenti bunu kullanır.
  app.get('/api/auth/google/config', (req, res) => {
    const clientId = getGoogleClientId();
    if (!clientId) return res.status(503).json({ success: false, error: 'GOOGLE_CLIENT_ID tanımlı değil' });
    res.json({ success: true, clientId });
  });

  // public/google-giris-test.html için: yalnız token'ı doğrulayıp bilgileri gösterir, oturum açmaz.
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

  app.post('/api/account/google', requireSameOrigin, loginLimiter, async (req, res) => {
    const credential = typeof req.body?.credential === 'string' ? req.body.credential : '';
    if (!credential) return res.status(400).json({ error: 'Google kimliği eksik' });

    let claims;
    try {
      claims = await verifyGoogleIdToken(credential);
    } catch (_error) {
      return res.status(401).json({ code: 'GOOGLE_INVALID', error: 'Google girişi doğrulanamadı' });
    }
    const sub = typeof claims?.sub === 'string' ? claims.sub : '';
    if (!sub) return res.status(401).json({ code: 'GOOGLE_INVALID', error: 'Google girişi doğrulanamadı' });
    const verifiedEmail = claims.email_verified === true && typeof claims.email === 'string'
      ? claims.email.trim().toLowerCase()
      : null;

    try {
      const linked = await Account.findOne({ googleSub: sub }).lean();

      if (req.body?.intent === 'link') {
        const current = await getSessionAccount(req);
        if (!current) return res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Önce giriş yapmalısınız' });
        if (linked && String(linked._id) !== String(current._id)) {
          return res.status(409).json({ code: 'GOOGLE_TAKEN', error: 'Bu Google hesabı başka bir hesaba bağlı' });
        }
        const update = { googleSub: sub };
        if (verifiedEmail && !(await Account.exists({ email: verifiedEmail, _id: { $ne: current._id } }))) {
          update.email = verifiedEmail;
        }
        const account = await Account.findByIdAndUpdate(current._id, { $set: update }, { returnDocument: 'after' }).lean();
        return res.json({ success: true, linked: true, account: publicAccount(account) });
      }

      if (linked) {
        await signInSession(req, linked);
        return res.json({ success: true, created: false, account: publicAccount(linked) });
      }

      // Yeni hesap: hesap açma sınırı yalnız burada uygulanır. Sınır aşılınca ara katman yanıtı
      // kendisi gönderir ve next'i çağırmaz; bu yüzden yanıtın bitmesi de beklenir.
      const allowed = await new Promise((resolve, reject) => {
        res.once('finish', () => resolve(false));
        accountCreationLimiter(req, res, error => (error ? reject(error) : resolve(true)));
      });
      if (!allowed || res.headersSent) return undefined;

      const email = verifiedEmail && !(await Account.exists({ email: verifiedEmail })) ? verifiedEmail : null;
      const username = await accountService.generateUniqueUsername(email || claims.name || 'okur');
      const account = await accountService.createAccount({
        username,
        name: typeof claims.name === 'string' ? claims.name : username,
        googleSub: sub,
        email,
        usernamePending: true
      });
      await signInSession(req, account);
      res.status(201).json({ success: true, created: true, account: publicAccount(account) });
    } catch (error) {
      if (error instanceof AccountError) {
        return res.status(error.status).json({ code: error.code, error: error.message });
      }
      console.error('Google ile giriş yapılamadı:', error);
      res.status(500).json({ error: 'Google ile giriş yapılamadı' });
    }
  });
}

module.exports = { registerGoogleAuthRoutes };
