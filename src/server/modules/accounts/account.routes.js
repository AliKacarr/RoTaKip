'use strict';

const { requireSameOrigin } = require('../../middleware/same-origin');
const {
  AccountError,
  publicAccount,
  validateNewPassword
} = require('./account.service');
const { validateNewUsername } = require('./account-username');
const { createAccountDeletion } = require('./account-deletion.service');
const { registerAccountDataRoutes } = require('./account-data.routes');
const { registerAccountImageRoutes } = require('./account-image.routes');

const LOGIN_FAILED_MESSAGE = 'Kullanıcı adı veya şifre hatalı';

function sendAccountError(res, error, fallbackMessage) {
  if (error instanceof AccountError) {
    return res.status(error.status).json({ code: error.code, error: error.message, groups: error.groups });
  }
  console.error(fallbackMessage, error);
  return res.status(500).json({ error: fallbackMessage });
}

function registerAccountRoutes(app, dependencies) {
  const {
    UserGroup,
    accountCreationLimiter,
    accountService,
    accountStreakService,
    getSessionAccount,
    isActiveUser,
    isProduction,
    loginLimiter,
    membershipService,
    requireAccount,
    sessionCookieName,
    signInSession,
    signOutSession
  } = dependencies;

  // Hesabın grupları: dizindeki her grup için üyelik dokümanı doğrulanır; silinmiş grup ya da
  // silinmiş üyelik dizinden düşürülür (membership.service sırası yarıda kalmışsa da onarılır).
  async function listAccountGroups(account) {
    const groupIds = (account.groups || []).map(group => group.groupId);
    if (!groupIds.length) return [];
    const groups = await UserGroup.find({ groupId: { $in: groupIds } })
      .select('groupId groupName groupImage visibility amountType')
      .lean();
    const groupById = new Map(groups.map(group => [group.groupId, group]));

    const results = await Promise.all((account.groups || []).map(async ({ groupId, joinedAt }) => {
      const group = groupById.get(groupId);
      const member = group ? await membershipService.getMembership(groupId, account._id).catch(() => null) : null;
      if (!group || !member) {
        await membershipService.removeAccountGroup(account._id, groupId).catch(error =>
          console.error(`Hesap grup dizini temizlenemedi (${groupId}):`, error)
        );
        return null;
      }
      return {
        groupId,
        groupName: group.groupName,
        groupImage: group.groupImage || null,
        visibility: group.visibility,
        authority: member.authority,
        active: isActiveUser(member),
        joinedAt: joinedAt || null
      };
    }));
    return results.filter(Boolean);
  }

  async function accountResponse(account) {
    return { account: publicAccount(account), groups: await listAccountGroups(account) };
  }

  // Oturumdaki hesap; girişsizken 200 + { account: null } (giriş kapısı bunu bekler).
  app.get('/api/account/me', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const account = await getSessionAccount(req);
      if (!account) return res.json({ account: null, groups: [] });
      res.json(await accountResponse(account));
    } catch (error) {
      console.error('Hesap bilgisi alınamadı:', error);
      res.status(500).json({ error: 'Hesap bilgisi alınamadı' });
    }
  });

  // Hesabın giriş serisi: Sayfam her açılışta çağırır, gün başına bir kez sayılır.
  // isNewDay → bugünün ilk sayımı (istemci karşılama bildirimini yalnız bunda gösterir).
  app.post('/api/account/login-streak', requireSameOrigin, requireAccount, async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const result = await accountStreakService.recordDailyVisit(req.account._id);
      if (!result) return res.status(404).json({ error: 'Hesap bulunamadı' });
      res.json(result);
    } catch (error) {
      sendAccountError(res, error, 'Giriş serisi güncellenemedi');
    }
  });

  app.post('/api/account/register', requireSameOrigin, accountCreationLimiter, async (req, res) => {
    try {
      const { name, username, password, consent } = req.body || {};
      if (consent !== true) {
        return res.status(400).json({ code: 'CONSENT_REQUIRED', error: 'Devam etmek için aydınlatma metnini onaylayın' });
      }
      const usernameError = validateNewUsername(username);
      if (usernameError) return res.status(400).json({ code: 'INVALID_USERNAME', error: usernameError });
      if (!(await accountService.isUsernameAvailable(username))) {
        return res.status(409).json({ code: 'USERNAME_TAKEN', error: 'Bu kullanıcı adı alınmış' });
      }
      const account = await accountService.createAccount({ name, username, password });
      await signInSession(req, account);
      res.status(201).json({ success: true, ...(await accountResponse(account)) });
    } catch (error) {
      sendAccountError(res, error, 'Hesap oluşturulamadı');
    }
  });

  app.post('/api/account/login', requireSameOrigin, loginLimiter, async (req, res) => {
    try {
      const { login, password } = req.body || {};
      const account = await accountService.findAccountByLogin(login);
      // Kullanıcı adı yoksa da aynı yanıt verilir (hangi adların kayıtlı olduğu sorgulanamasın).
      if (!account || !(await accountService.verifyPassword(account, password))) {
        return res.status(401).json({ code: 'LOGIN_FAILED', error: LOGIN_FAILED_MESSAGE });
      }
      await signInSession(req, account);
      res.json({ success: true, ...(await accountResponse(account)) });
    } catch (error) {
      sendAccountError(res, error, 'Giriş yapılamadı');
    }
  });

  app.post('/api/account/logout', requireSameOrigin, async (req, res) => {
    try {
      await signOutSession(req);
      res.clearCookie(sessionCookieName, { httpOnly: true, sameSite: 'lax', secure: isProduction, path: '/' });
      res.json({ success: true });
    } catch (error) {
      console.error('Oturum kapatılamadı:', error);
      res.status(500).json({ error: 'Oturum kapatılamadı' });
    }
  });

  app.get('/api/account/username-available', async (req, res) => {
    try {
      const username = typeof req.query.u === 'string' ? req.query.u : '';
      const validationError = validateNewUsername(username);
      if (validationError) return res.json({ available: false, error: validationError });
      const account = await getSessionAccount(req);
      const available = await accountService.isUsernameAvailable(username, account?._id || null);
      res.json({ available, error: available ? null : 'Bu kullanıcı adı alınmış' });
    } catch (error) {
      console.error('Kullanıcı adı kontrol edilemedi:', error);
      res.status(500).json({ error: 'Kullanıcı adı kontrol edilemedi' });
    }
  });

  // Ad ve kullanıcı adı (profil resmi ayrı yükleme rotasıyla değişir).
  app.put('/api/account/profile', requireSameOrigin, requireAccount, async (req, res) => {
    try {
      const { name, username } = req.body || {};
      if (username !== undefined && !(await accountService.isUsernameAvailable(username, req.account._id))) {
        return res.status(409).json({ code: 'USERNAME_TAKEN', error: 'Bu kullanıcı adı alınmış' });
      }
      const { account } = await accountService.updateAccountProfile(req.account._id, { name, username });
      res.json({ success: true, ...(await accountResponse(account)) });
    } catch (error) {
      sendAccountError(res, error, 'Profil güncellenemedi');
    }
  });

  // Şifresi olan hesap mevcut şifresini doğrular; yalnız Google'la açılmış hesap ilk şifresini koyar.
  app.put('/api/account/password', requireSameOrigin, loginLimiter, requireAccount, async (req, res) => {
    try {
      const { currentPassword, newPassword } = req.body || {};
      if (req.account.passwordHash && !(await accountService.verifyPassword(req.account, currentPassword))) {
        return res.status(401).json({ code: 'WRONG_PASSWORD', error: 'Mevcut şifre hatalı' });
      }
      const passwordError = validateNewPassword(newPassword);
      if (passwordError) return res.status(400).json({ code: 'INVALID_PASSWORD', error: passwordError });
      await accountService.setAccountPassword(req.account._id, newPassword);
      await accountService.invalidateAccountSessions(req.account._id, req.sessionID);
      res.json({ success: true });
    } catch (error) {
      sendAccountError(res, error, 'Şifre güncellenemedi');
    }
  });

  registerAccountImageRoutes(app, dependencies);
  registerAccountDataRoutes(app, dependencies);

  // Hesap silme. Şifreli hesap şifresini, yalnız Google'la açılmış hesap kullanıcı adını yazarak onaylar.
  const accountDeletion = createAccountDeletion(dependencies);

  app.get('/api/account/deletion-check', requireAccount, async (req, res) => {
    try {
      const { blockers, groupsToDelete } = await accountDeletion.planDeletion(req.account);
      res.json({
        blockers,
        groupsToDelete: groupsToDelete.map(group => ({ groupId: group.groupId, groupName: group.groupName }))
      });
    } catch (error) {
      sendAccountError(res, error, 'Hesap silme kontrol edilemedi');
    }
  });

  app.delete('/api/account', requireSameOrigin, loginLimiter, requireAccount, async (req, res) => {
    try {
      const { password, confirmUsername } = req.body || {};
      const confirmed = req.account.passwordHash
        ? await accountService.verifyPassword(req.account, password)
        : typeof confirmUsername === 'string' && confirmUsername.trim() === req.account.username;
      if (!confirmed) {
        return res.status(401).json({
          code: 'CONFIRMATION_FAILED',
          error: req.account.passwordHash ? 'Şifre hatalı' : 'Kullanıcı adınızı doğru yazın'
        });
      }
      const result = await accountDeletion.deleteAccount(req.account);
      result.cleanupErrors.forEach(error => console.error('Hesap silinirken temizlik hatası:', error));
      await signOutSession(req).catch(() => {});
      res.clearCookie(sessionCookieName, { httpOnly: true, sameSite: 'lax', secure: isProduction, path: '/' });
      res.json({ success: true, deletedGroups: result.deletedGroups });
    } catch (error) {
      sendAccountError(res, error, 'Hesap silinemedi');
    }
  });
}

module.exports = {
  registerAccountRoutes
};
