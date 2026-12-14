'use strict';

const MAX_READING_GOAL = 1440; // dakika biriminde bir gün; sayfa için de yeterli üst sınır

// Ad, kullanıcı adı, şifre ve profil resmi kişisel hesabındır: değişiklik hesaba yazılır ve
// hesabın tüm gruplarındaki kopyalara yansır (account.service updateAccountProfile).
function registerProfileRoutes(app, dependencies) {
  const {
    AccountError,
    accountService,
    deleteFromDropboxByUrl,
    getGroupCollections,
    isAllowedAvatarPath,
    isDropboxHostedUrl,
    isValidPassword,
    isValidText,
    requireSelf
  } = dependencies;

  // Hesabın profil resmini değiştirir; eski Dropbox resmi farklıysa silinir.
  async function replaceProfileImage(userId, groupId, imageUrl) {
    let oldImageUrl = null;
    const account = await accountService.findAccountById(userId);
    if (account) {
      const { previous } = await accountService.updateAccountProfile(userId, { profileImage: imageUrl });
      oldImageUrl = previous.profileImage;
    } else {
      // Göç edilmemiş eski üyelik: yalnız gruptaki doküman.
      const { users } = getGroupCollections(groupId);
      const user = await users.findByIdAndUpdate(userId, { profileImage: imageUrl }).lean();
      if (!user) return false;
      oldImageUrl = user.profileImage;
    }
    if (oldImageUrl && oldImageUrl !== imageUrl && isDropboxHostedUrl(oldImageUrl)) {
      deleteFromDropboxByUrl(oldImageUrl).catch(error =>
        console.error('Eski profil resmi temizlenemedi:', error)
      );
    }
    return true;
  }

  // Profil resmi hesabındır: yalnız kişinin kendisi değiştirir (yönetici başkasınınkini değiştiremez).
  app.post('/api/update-user-avatar', requireSelf, async (req, res) => {
    try {
      const { userId, groupId, avatarPath } = req.body;
      if (!userId || !groupId || !avatarPath) {
        return res.status(400).json({ success: false, message: 'Gerekli parametreler eksik' });
      }
      if (!isAllowedAvatarPath(avatarPath, 'userAvatars')) {
        return res.status(400).json({ success: false, message: 'Geçersiz avatar seçimi' });
      }

      const { users } = getGroupCollections(groupId);
      if (!(await users.exists({ _id: userId }))) {
        return res.status(404).json({ success: false, message: 'Kullanıcı bulunamadı' });
      }
      await replaceProfileImage(userId, groupId, avatarPath);
      return res.json({ success: true, message: 'Avatar güncellendi' });
    } catch (error) {
      console.error('Avatar güncellenirken hata:', error);
      return res.status(500).json({ success: false, message: 'Avatar güncellenemedi' });
    }
  });

  // Eski profil penceresi: username = görünen ad, memberName = kullanıcı adı.
  app.post('/api/update-user-settings', requireSelf, async (req, res) => {
    try {
      const { userId, username, memberName, password } = req.body;
      if (!userId) {
        return res.status(400).json({ success: false, message: 'Kullanıcı ID ve Grup ID gerekli' });
      }
      if ((username && !isValidText(username, 40)) || (memberName && !isValidText(memberName, 40))) {
        return res.status(400).json({ success: false, message: 'Kullanıcı alanları en fazla 40 karakter olabilir' });
      }
      if (password && !isValidPassword(password)) {
        return res.status(400).json({ success: false, message: 'Şifre 6-40 karakter arasında olmalıdır' });
      }
      if (memberName && !(await accountService.isUsernameAvailable(memberName, req.auth.accountId))) {
        return res.status(409).json({ success: false, message: 'Bu kullanıcı adı zaten kullanılıyor' });
      }

      await accountService.updateAccountProfile(req.auth.accountId, {
        name: username || undefined,
        username: memberName || undefined,
        legacyUsername: true
      });
      if (password) {
        await accountService.setAccountPassword(req.auth.accountId, password, { legacy: true });
        await accountService.invalidateAccountSessions(req.auth.accountId, req.sessionID);
      }

      return res.json({ success: true, message: 'Ayarlar güncellendi' });
    } catch (error) {
      if (error instanceof AccountError) {
        return res.status(error.status).json({ success: false, message: error.message });
      }
      console.error('Ayarlar güncellenirken hata:', error);
      return res.status(500).json({ success: false, message: 'Ayarlar güncellenemedi' });
    }
  });

  // Günlük okuma hedefi: üye yalnız kendi hedefini belirler; null hedefi kaldırır.
  app.put('/api/reading-goal/:groupId/:userId', requireSelf, async (req, res) => {
    try {
      const { userId } = req.params;
      const raw = req.body?.readingGoal;
      const readingGoal = raw === null || raw === '' ? null : Number(raw);
      if (readingGoal !== null && (!Number.isInteger(readingGoal) || readingGoal < 1 || readingGoal > MAX_READING_GOAL)) {
        return res.status(400).json({ success: false, message: `Hedef 1 ile ${MAX_READING_GOAL} arasında bir tam sayı olmalıdır` });
      }

      const { users } = getGroupCollections(req.auth.groupId);
      const updatedUser = await users.findByIdAndUpdate(userId, { $set: { readingGoal } }, { returnDocument: 'after' }).lean();
      if (!updatedUser) {
        return res.status(404).json({ success: false, message: 'Kullanıcı bulunamadı' });
      }
      return res.json({ success: true, readingGoal });
    } catch (error) {
      console.error('Okuma hedefi güncellenirken hata:', error);
      return res.status(500).json({ success: false, message: 'Hedef kaydedilemedi' });
    }
  });

  app.post('/api/remove-user-profile-image', requireSelf, async (req, res) => {
    try {
      const { userId, groupId } = req.body;
      if (!userId || !groupId) {
        return res.status(400).json({ success: false, message: 'Kullanıcı ID ve Grup ID gerekli' });
      }
      const { users } = getGroupCollections(groupId);
      if (!(await users.exists({ _id: userId }))) {
        return res.status(404).json({ success: false, message: 'Kullanıcı bulunamadı' });
      }
      await replaceProfileImage(userId, groupId, '/images/default.png');
      return res.json({ success: true, message: 'Profil resmi silindi' });
    } catch (error) {
      console.error('Profil resmi silinirken hata:', error);
      return res.status(500).json({ success: false, message: 'Profil resmi silinemedi' });
    }
  });
}

module.exports = {
  registerProfileRoutes
};
