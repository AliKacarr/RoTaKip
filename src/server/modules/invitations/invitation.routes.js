'use strict';

const bcrypt = require('bcrypt');
const fs = require('fs');
const path = require('path');

const {
  generateInviteCode,
  hashInviteCode,
  normalizeInviteCode
} = require('./invite-code');

function registerInvitationRoutes(app, dependencies) {
  const {
    INVITE_TTL_MS,
    Invite,
    UserGroup,
    accountCreationLimiter,
    activeUserQuery,
    authenticateSession,
    buildDropboxImageFileName,
    deleteFromDropboxByUrl,
    getGroupCollections,
    invalidateUserSessions,
    inviteCodeLimiter,
    isAllowedAvatarPath,
    isDropboxHostedUrl,
    isSafeGroupId,
    isValidPassword,
    isValidText,
    normalizeFileName,
    publicPath,
    requireGroupAdmin,
    requireValidUploadedImages,
    unlinkWithRetry,
    upload,
    uploadToDropboxWithRetry
  } = dependencies;

  // 3.4. DAVET SİSTEMİ
  // ============================================================================
  // Yönetici bir üye için 8 karakterlik kod üretir. Üye kodu Gruplar › "Davet kodum var"
  // bölümüne yazar; kod grubu ve üyeyi bulur, üye kendi adını, üye adını ve şifresini belirler.
  // Kod üyeye özeldir: herkesi gruba alan ortak bir kod yoktur.

  async function findActiveInvite(rawCode, groupId = null) {
    const code = normalizeInviteCode(rawCode);
    if (!code) return null;
    const query = { inviteTokenHash: hashInviteCode(code), expiresAt: { $gt: new Date() } };
    if (groupId) query.groupId = groupId;
    return Invite.findOne(query).lean();
  }

  async function createUniqueInviteCode() {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = generateInviteCode();
      if (!(await Invite.exists({ inviteTokenHash: hashInviteCode(code) }))) return code;
    }
    throw new Error('Benzersiz davet kodu üretilemedi');
  }

  // Davet kodu oluşturma: üyenin önceki kodları geçersiz olur, yalnız son kod çalışır.
  app.post('/api/create-invite/:groupId', requireGroupAdmin, async (req, res) => {
    try {
      const { groupId } = req.params;
      const userId = typeof req.body?.userId === 'string' ? req.body.userId : '';

      const group = await UserGroup.findOne({ groupId }).lean();
      if (!group) {
        return res.status(404).json({ error: 'Grup bulunamadı' });
      }

      const { users } = getGroupCollections(groupId);
      const user = userId ? await users.findOne({ _id: userId, ...activeUserQuery() }).lean() : null;
      if (!user) {
        return res.status(404).json({ error: 'Kullanıcı bulunamadı' });
      }

      const inviteCode = await createUniqueInviteCode();
      await Invite.deleteMany({ groupId, userId: String(user._id) });
      const invite = await Invite.create({
        inviteTokenHash: hashInviteCode(inviteCode),
        userId: String(user._id),
        userName: user.name || '',
        groupId,
        expiresAt: new Date(Date.now() + INVITE_TTL_MS)
      });

      res.json({
        success: true,
        inviteCode,
        expiresAt: invite.expiresAt,
        userName: user.name || '',
        groupName: group.groupName,
        groupId: group.groupId
      });
    } catch (error) {
      console.error('Davet kodu oluşturma hatası:', error);
      res.status(500).json({ error: 'Davet kodu oluşturulurken hata oluştu' });
    }
  });

  // Davet kodunu çözme: grup bilinmeden kodla grubu ve davet edilen üyeyi bulur.
  app.post('/api/invite-code/resolve', inviteCodeLimiter, async (req, res) => {
    try {
      const rawCode = req.body?.code;
      if (!normalizeInviteCode(rawCode)) {
        return res.status(400).json({ error: 'Davet kodu 8 karakter olmalıdır' });
      }

      const invite = await findActiveInvite(rawCode);
      if (!invite || !isSafeGroupId(invite.groupId)) {
        return res.status(404).json({ error: 'Davet kodu geçersiz ya da süresi dolmuş' });
      }

      const group = await UserGroup.findOne({ groupId: invite.groupId }).lean();
      const { users } = getGroupCollections(invite.groupId);
      const user = group
        ? await users.findOne({ _id: invite.userId, ...activeUserQuery() }).lean()
        : null;
      if (!group || !user) {
        return res.status(404).json({ error: 'Davet kodu geçersiz ya da süresi dolmuş' });
      }

      res.json({
        success: true,
        groupId: group.groupId,
        groupName: group.groupName,
        groupImage: group.groupImage || null,
        name: user.name || ''
      });
    } catch (error) {
      console.error('Davet kodu çözme hatası:', error);
      res.status(500).json({ error: 'Davet kodu kontrol edilirken hata oluştu' });
    }
  });

  // Davet doğrulama endpoint'i (grup sayfası, kod ?invite= ile gelir)
  app.get('/api/verify-invite/:groupId', inviteCodeLimiter, async (req, res) => {
    try {
      const decodedGroupId = req.params.groupId;
      const { invite } = req.query;

      if (!invite || typeof invite !== 'string') {
        return res.status(400).json({ error: 'Davet kodu gerekli' });
      }

      const inviteRecord = await findActiveInvite(invite, decodedGroupId);
      if (!inviteRecord) {
        return res.status(404).json({ error: 'Geçersiz veya süresi dolmuş davet' });
      }

      // Kullanıcı bilgilerini al
      const { users } = getGroupCollections(decodedGroupId);
      const user = await users.findOne({
        _id: inviteRecord.userId,
        ...activeUserQuery()
      }).lean();

      if (!user) {
        return res.status(404).json({ error: 'Kullanıcı bulunamadı' });
      }

      // Grup bilgilerini al
      const group = await UserGroup.findOne({ groupId: decodedGroupId }).lean();
      if (!group) {
        return res.status(404).json({ error: 'Grup bulunamadı' });
      }

      res.json({
        success: true,
        groupName: group.groupName,
        groupId: group.groupId,
        userId: user._id,
        username: user.username,
        name: user.name,
        authority: user.authority,
        profileImage: user.profileImage
      });
    } catch (error) {
      console.error('Davet doğrulama hatası:', error);
      res.status(500).json({ error: 'Davet doğrulanırken hata oluştu' });
    }
  });

  // Kullanıcı bilgilerini güncelleme endpoint'i
  app.post('/api/update-user-via-invite/:groupId', accountCreationLimiter, upload.single('profileImage'), requireValidUploadedImages, async (req, res) => {
    let uploadedProfileImageUrl = null;
    let userUpdated = false;
    try {
      const { groupId } = req.params;
      const { inviteToken, userName, memberName, memberPassword, selectedAvatarPath } = req.body;
      const profileImageFile = req.file;

      if (!inviteToken || !isValidText(userName, 40) || !isValidText(memberName, 40) || !memberPassword) {
        return res.status(400).json({ error: 'Tüm alanlar gerekli' });
      }
      if (!isValidPassword(memberPassword)) {
        return res.status(400).json({ error: 'Şifre 6-40 karakter arasında olmalıdır' });
      }
      if (!isAllowedAvatarPath(selectedAvatarPath, 'userAvatars')) {
        return res.status(400).json({ error: 'Geçersiz avatar seçimi' });
      }

      const invite = await findActiveInvite(inviteToken, groupId);
      if (!invite) {
        return res.status(404).json({ error: 'Davet kodu geçersiz ya da süresi dolmuş' });
      }

      // Kullanıcı bilgilerini al
      const { users } = getGroupCollections(groupId);
      const user = await users.findOne({
        _id: invite.userId,
        ...activeUserQuery()
      }).lean();

      if (!user) {
        return res.status(404).json({ error: 'Kullanıcı bulunamadı' });
      }
      if (memberName !== user.username && await users.exists({
        _id: { $ne: invite.userId },
        username: memberName
      })) {
        return res.status(409).json({ error: 'Bu kullanıcı adı zaten kullanılıyor' });
      }

      // Şifreyi hash'le
      const hashedMemberPassword = await bcrypt.hash(memberPassword, 10);

      // Profil resmi yolu
      let profileImagePath = user.profileImage || '/images/default.png';
      const oldImageUrl = user.profileImage; // Eski resim URL'ini sakla

      // Eğer avatar seçildiyse, onu kullan
      if (selectedAvatarPath) {
        profileImagePath = selectedAvatarPath;
      } else if (profileImageFile) {
        const localPath = path.join(publicPath, 'uploads', profileImageFile.filename);
        try {
          const fileBuffer = fs.readFileSync(localPath);
          const grpMeta = await UserGroup.findOne({ groupId }).lean();
          const origName = profileImageFile.originalname || profileImageFile.filename;
          const dropboxFileName = buildDropboxImageFileName({
            prefix: 'davet-profil',
            groupName: grpMeta ? grpMeta.groupName : groupId,
            groupId,
            userLabel: userName || memberName,
            sourceBase: path.parse(normalizeFileName(origName)).name,
            ext: (path.extname(origName) || '.jpg').toLowerCase()
          });
          profileImagePath = await uploadToDropboxWithRetry(fileBuffer, dropboxFileName, 'userImages');
          uploadedProfileImageUrl = profileImagePath;
          await unlinkWithRetry(localPath);
        } catch (dropboxError) {
          console.error('Dropbox yükleme hatası:', dropboxError);
          await unlinkWithRetry(localPath);
          return res.status(503).json({
            error:
              'Profil resmi buluta yüklenemedi. İnternet bağlantınızı kontrol edip tekrar deneyin.'
          });
        }
      }

      // Kullanıcı bilgilerini güncelle
      const updatedUser = await users.findByIdAndUpdate(invite.userId, {
        username: memberName,
        userpassword: hashedMemberPassword,
        name: userName,
        profileImage: profileImagePath
      }, { returnDocument: 'after' });
      if (!updatedUser) throw new Error('Kullanıcı güncelleme sırasında silindi');
      userUpdated = true;

      if (profileImagePath !== oldImageUrl && isDropboxHostedUrl(oldImageUrl)) {
        deleteFromDropboxByUrl(oldImageUrl).catch(err =>
          console.error('Eski resim silme hatası:', err)
        );
      }

      // Kod tek kullanımlıktır
      await Invite.findByIdAndDelete(invite._id);

      // Grup bilgilerini al
      const group = await UserGroup.findOne({ groupId }).lean();

      await invalidateUserSessions(groupId, invite.userId);
      await authenticateSession(req, groupId, updatedUser);

      res.json({
        success: true,
        groupId: group.groupId,
        groupName: group.groupName,
        userId: user._id,
        username: memberName,
        name: userName,
        authority: user.authority,
        profileImage: profileImagePath
      });

    } catch (error) {
      if (uploadedProfileImageUrl && !userUpdated) {
        await deleteFromDropboxByUrl(uploadedProfileImageUrl).catch(cleanupError =>
          console.error('Kaydedilemeyen davet profil resmi temizlenemedi:', cleanupError)
        );
      }
      console.error('Kullanıcı güncelleme hatası:', error);
      if (error?.code === 11000) {
        return res.status(409).json({ error: 'Bu kullanıcı adı zaten kullanılıyor' });
      }
      res.status(500).json({ error: 'Kullanıcı güncellenirken hata oluştu' });
    }
  });


}

module.exports = {
  registerInvitationRoutes
};
