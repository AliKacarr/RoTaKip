'use strict';

const { requireSameOrigin } = require('../../middleware/same-origin');

// 3.6. GRUBA KATILMA İSTEKLERİ
// Girişli hesap gruba istek gönderir, yönetici onaylar ya da reddeder. Kişi davet edilmişse
// istek beklemeden üye olur. Ad, kullanıcı adı ve resim istekte yalnız yönetici listesi için
// hesaptan kopyalanır. accountId'si olmayan istekler hesap sisteminden önceki girişsiz formdan
// kalmıştır; kabul edilince istekteki ad/şifreyle hesap açılır.
function registerJoinRequestRoutes(app, dependencies) {
  const {
    AccountError,
    JoinRequest,
    UserGroup,
    accountService,
    deleteFromDropboxByUrl,
    invitationService,
    isDropboxHostedUrl,
    isSafeGroupId,
    requireAccount,
    requireGroupAdmin,
    requireJoinRequestAdmin,
    safeUser
  } = dependencies;

  function sendError(res, error, fallbackMessage) {
    if (error instanceof AccountError) return res.status(error.status).json({ code: error.code, error: error.message });
    console.error(fallbackMessage, error);
    return res.status(500).json({ error: fallbackMessage });
  }

  app.post('/api/groups/:groupId/join-requests', requireSameOrigin, requireAccount, async (req, res) => {
    try {
      const { groupId } = req.params;
      if (!isSafeGroupId(groupId)) return res.status(400).json({ error: 'Geçersiz grup' });
      if (!(await UserGroup.exists({ groupId }))) return res.status(404).json({ error: 'Grup bulunamadı' });

      const account = req.account;
      const status = await invitationService.membershipStatus(groupId, account._id);
      if (status.member?.active) return res.status(409).json({ code: 'ALREADY_MEMBER', error: 'Zaten bu grubun üyesisiniz' });
      if (status.member) {
        return res.status(409).json({ code: 'PASSIVE_MEMBER', error: 'Bu grupta pasif üyesiniz. Grup yöneticinizle iletişime geçin.' });
      }
      if (status.invitation) {
        await invitationService.joinGroup(groupId, account);
        return res.json({ success: true, joined: true, message: 'Davetli olduğunuz için gruba katıldınız' });
      }
      if (status.request) return res.status(409).json({ code: 'ALREADY_REQUESTED', error: 'Bu grup için zaten bekleyen bir isteğiniz var' });

      const joinRequest = await JoinRequest.create({
        groupId,
        accountId: String(account._id),
        userName: account.username,
        name: account.name || account.username,
        profileImage: account.profileImage || '/images/default.png',
        status: 'pending'
      });
      res.json({ success: true, requestId: String(joinRequest._id), message: 'Katılma isteğiniz gönderildi' });
    } catch (error) {
      sendError(res, error, 'Katılma isteği gönderilemedi');
    }
  });

  // Kişinin kendi bekleyen isteğini geri çekmesi.
  app.delete('/api/groups/:groupId/join-requests/mine', requireSameOrigin, requireAccount, async (req, res) => {
    try {
      const { groupId } = req.params;
      if (!isSafeGroupId(groupId)) return res.status(400).json({ error: 'Geçersiz grup' });
      await JoinRequest.deleteMany({ groupId, accountId: String(req.account._id), status: 'pending' });
      res.json({ success: true });
    } catch (error) {
      sendError(res, error, 'İstek geri çekilemedi');
    }
  });

  // Gruba gelen bekleyen istekler (yönetici).
  app.get('/api/join-requests/:groupId', requireGroupAdmin, async (req, res) => {
    try {
      const joinRequests = await JoinRequest.find({ groupId: req.params.groupId, status: 'pending' })
        .sort({ createdAt: -1 })
        .lean();
      res.json({
        success: true,
        requests: joinRequests.map(request => ({
          _id: request._id,
          groupId: request.groupId,
          userName: request.userName,
          name: request.name,
          profileImage: request.profileImage,
          status: request.status,
          createdAt: request.createdAt,
          expiresAt: request.expiresAt
        }))
      });
    } catch (error) {
      sendError(res, error, 'Katılma istekleri getirilirken hata oluştu');
    }
  });

  app.post('/api/accept-join-request/:requestId', requireJoinRequestAdmin, async (req, res) => {
    try {
      const joinRequest = req.joinRequest;
      if (joinRequest.status !== 'pending') return res.status(400).json({ error: 'Bu istek zaten işlenmiş' });

      let account = joinRequest.accountId ? await accountService.findAccountById(joinRequest.accountId) : null;
      if (joinRequest.accountId && !account) {
        await JoinRequest.deleteOne({ _id: joinRequest._id });
        return res.status(404).json({ error: 'İsteği gönderen hesap artık yok' });
      }
      if (!account) {
        // Hesap sisteminden önceki girişsiz istek: istekteki bilgilerle hesap açılır.
        account = await accountService.findAccountById(joinRequest._id) || await accountService.createAccount({
          _id: joinRequest._id,
          username: joinRequest.userName,
          passwordHash: joinRequest.password,
          name: joinRequest.name,
          profileImage: joinRequest.profileImage,
          legacyUsername: true
        });
      }

      const createdUser = await invitationService.joinGroup(joinRequest.groupId, account);
      await JoinRequest.deleteOne({ _id: joinRequest._id });

      res.json({
        success: true,
        message: 'Katılma isteği başarıyla kabul edildi',
        user: safeUser(createdUser, true)
      });
    } catch (error) {
      if (error?.code === 'USERNAME_TAKEN') {
        return res.status(409).json({ error: 'İsteğin kullanıcı adını bu arada başka biri almış; isteği reddedip kişiden yeniden istemesini isteyin' });
      }
      sendError(res, error, 'Katılma isteği kabul edilirken hata oluştu');
    }
  });

  app.post('/api/reject-join-request/:requestId', requireJoinRequestAdmin, async (req, res) => {
    try {
      const joinRequest = req.joinRequest;
      if (joinRequest.status !== 'pending') return res.status(400).json({ error: 'Bu istek zaten işlenmiş' });
      await JoinRequest.deleteOne({ _id: joinRequest._id });

      // Yalnız eski girişsiz isteğin kendi yüklediği resim silinir; hesaplı istekte resim hesabındır.
      if (!joinRequest.accountId && isDropboxHostedUrl(joinRequest.profileImage)) {
        deleteFromDropboxByUrl(joinRequest.profileImage).catch(error =>
          console.error('Katılma isteği profil resmi silinemedi:', error)
        );
      }

      const group = await UserGroup.findOne({ groupId: joinRequest.groupId }).select('groupName').lean();
      res.json({ success: true, groupName: group ? group.groupName : '', message: 'Katılma isteği reddedildi' });
    } catch (error) {
      sendError(res, error, 'Katılma isteği reddedilirken hata oluştu');
    }
  });
}

module.exports = {
  registerJoinRequestRoutes
};
