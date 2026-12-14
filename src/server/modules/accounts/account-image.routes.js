'use strict';

const fs = require('fs');
const path = require('path');

const { requireSameOrigin } = require('../../middleware/same-origin');
const { DEFAULT_PROFILE_IMAGE, publicAccount } = require('./account.service');

const PROFILE_IMAGE_MAX_SIZE = 512;

// Hesabın profil resmi (Sayfam › Profili düzenle): hazır avatar, cihazdan yükleme (WebP'ye çevrilip
// Dropbox'a yüklenir) ya da kaldırma. Resim hesabındır; tüm gruplardaki kopyalar da güncellenir.
function registerAccountImageRoutes(app, dependencies) {
  const {
    accountService,
    buildDropboxImageFileName,
    convertToWebP,
    deleteFromDropboxByUrl,
    isAllowedAvatarPath,
    isDropboxHostedUrl,
    normalizeFileName,
    publicPath,
    requireAccount,
    requireValidUploadedImages,
    unlinkWithRetry,
    upload,
    uploadToDropboxWithRetry
  } = dependencies;

  async function replaceImage(account, imageUrl) {
    const { account: updated, previous } = await accountService.updateAccountProfile(account._id, { profileImage: imageUrl });
    if (previous.profileImage && previous.profileImage !== imageUrl && isDropboxHostedUrl(previous.profileImage)) {
      deleteFromDropboxByUrl(previous.profileImage).catch(error =>
        console.error('Eski profil resmi silinemedi:', error)
      );
    }
    return updated;
  }

  app.put('/api/account/avatar', requireSameOrigin, requireAccount, async (req, res) => {
    try {
      const avatarPath = req.body?.avatarPath;
      if (!avatarPath || !isAllowedAvatarPath(avatarPath, 'userAvatars')) {
        return res.status(400).json({ error: 'Geçersiz avatar seçimi' });
      }
      const account = await replaceImage(req.account, avatarPath);
      res.json({ success: true, account: publicAccount(account) });
    } catch (error) {
      console.error('Avatar güncellenemedi:', error);
      res.status(500).json({ error: 'Avatar güncellenemedi' });
    }
  });

  app.delete('/api/account/profile-image', requireSameOrigin, requireAccount, async (req, res) => {
    try {
      const account = await replaceImage(req.account, DEFAULT_PROFILE_IMAGE);
      res.json({ success: true, account: publicAccount(account) });
    } catch (error) {
      console.error('Profil resmi kaldırılamadı:', error);
      res.status(500).json({ error: 'Profil resmi kaldırılamadı' });
    }
  });

  app.post('/api/account/profile-image', requireSameOrigin, requireAccount, upload.single('profileImage'), requireValidUploadedImages, async (req, res) => {
    const file = req.file;
    if (!file) return res.status(400).json({ error: 'Resim seçilmedi' });
    const baseName = path.parse(normalizeFileName(file.originalname || 'profil')).name;
    const webpPath = path.join(publicPath, 'uploads', `${Date.now()}-${baseName}.webp`);
    let uploadedUrl = null;
    try {
      const converted = await convertToWebP(file.path, webpPath, { maxSize: PROFILE_IMAGE_MAX_SIZE });
      const sourcePath = converted ? webpPath : file.path;
      const fileBuffer = await fs.promises.readFile(sourcePath);
      const dropboxFileName = buildDropboxImageFileName({
        prefix: 'hesap-profil',
        groupName: 'hesap',
        groupId: String(req.account._id),
        userLabel: req.account.username,
        sourceBase: baseName,
        ext: converted ? '.webp' : (path.extname(file.originalname || '') || '.jpg')
      });
      try {
        uploadedUrl = await uploadToDropboxWithRetry(fileBuffer, dropboxFileName, 'userImages');
      } catch (dropboxError) {
        console.error('Profil resmi Dropbox\'a yüklenemedi:', dropboxError);
        return res.status(503).json({ error: 'Profil resmi buluta yüklenemedi. İnternet bağlantınızı kontrol edip tekrar deneyin.' });
      }
      const account = await replaceImage(req.account, uploadedUrl);
      res.json({ success: true, account: publicAccount(account) });
    } catch (error) {
      if (uploadedUrl) await deleteFromDropboxByUrl(uploadedUrl).catch(() => {});
      console.error('Profil resmi güncellenemedi:', error);
      res.status(500).json({ error: 'Profil resmi güncellenemedi' });
    } finally {
      await unlinkWithRetry(webpPath);
      await unlinkWithRetry(file.path);
    }
  });
}

module.exports = {
  registerAccountImageRoutes
};
