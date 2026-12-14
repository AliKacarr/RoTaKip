'use strict';

const fs = require('fs');
const path = require('path');
const { SIZE_BUCKETS, createGroupRankingService } = require('./group-ranking.service');

const GROUP_REPORT_COLLECTION = 'grup_bildirimleri';
// Bir hesabın kurabileceği en fazla grup sayısı (silinen grup yer açar).
const MAX_GROUPS_PER_ACCOUNT = 10;
const GROUP_REPORT_REASONS = Object.freeze(['uygunsuz', 'sahte', 'spam', 'diger']);

function registerGroupRoutes(app, dependencies) {
  const {
    UserGroup,
    INACTIVE_MEMBER_ACTION_NONE,
    READING_EDIT_POLICY_ALL,
    Account,
    DEFAULT_HERO_THEME,
    HERO_UPLOADED_THEME,
    VALID_AMOUNT_TYPES,
    VALID_INACTIVE_MEMBER_ACTIONS,
    VALID_READING_EDIT_POLICIES,
    accountCreationLimiter,
    accountService,
    activeUserQuery,
    buildDropboxImageFileName,
    convertToWebP,
    createIndexesForGroup,
    deleteGroupDropboxImages,
    deleteGroupCoverFromDropboxByUrl,
    deleteGroupImageFromDropboxByUrl,
    dropGroupCollections,
    GROUP_COVER_FOLDER,
    generateGroupId,
    getGroupCollections,
    groupMonthStatsService,
    heroPictureKey,
    ilahiReportLimiter,
    getSessionAccount,
    isAllowedAvatarPath,
    isDropboxHostedUrl,
    isSafeGroupId,
    isValidHeroTheme,
    isValidPassword,
    isValidText,
    istanbulDateKey,
    invitationService,
    logSiteActivity,
    membershipService,
    normalizeAmountType,
    normalizeFileName,
    normalizeHeroTheme,
    normalizeInactiveMemberAction,
    normalizeReadingEditPolicy,
    publicPath,
    removeUploadedFiles,
    requireGroupAdmin,
    requireReadableGroup,
    requireValidUploadedImages,
    resolveLogActor,
    rollbackGroupCreation,
    signInSession,
    unlinkWithRetry,
    uploadGroupImage,
    uploadToDropbox
  } = dependencies;

  // 3.1. GRUP YÖNETİMİ
  // ============================================================================

  // Grup doğrulama endpoint'i
  app.get('/api/group/:groupId', async (req, res) => {
    try {
      const { groupId } = req.params;
      const group = await UserGroup.findOne({ groupId }).lean();

      if (!group) {
        return res.status(404).json({ error: 'Grup bulunamadı' });
      }

      res.json({
        group: {
          ...group,
          amountType: normalizeAmountType(group.amountType),
          heroTheme: normalizeHeroTheme(group.heroTheme),
          readingEditPolicy: normalizeReadingEditPolicy(group.readingEditPolicy),
          inactiveMemberAction: normalizeInactiveMemberAction(group.inactiveMemberAction)
        }
      });
    } catch (error) {
      console.error('Error fetching group:', error);
      res.status(500).json({ error: 'Server error' });
    }
  });

  // Grup bildirimi: sebep başına sayaç tutulur; aynı grup tekrar bildirilirse yeni kayıt açılmaz.
  app.post('/api/group-reports/:groupId', ilahiReportLimiter, async (req, res) => {
    try {
      const { groupId } = req.params;
      const reason = req.body && req.body.reason;
      if (!isSafeGroupId(groupId) || !GROUP_REPORT_REASONS.includes(reason)) {
        return res.status(400).json({ error: 'Bildirim gönderilemedi' });
      }
      if (!(await UserGroup.exists({ groupId }))) {
        return res.status(404).json({ error: 'Grup bulunamadı' });
      }
      const date = new Date();
      await UserGroup.db.collection(GROUP_REPORT_COLLECTION).updateOne(
        { groupId },
        {
          $inc: { bildirimSayisi: 1, [`sebepler.${reason}`]: 1 },
          $set: { sonTarih: date },
          $setOnInsert: { ilkTarih: date, durum: 'beklemede' }
        },
        { upsert: true }
      );
      res.json({ success: true });
    } catch (error) {
      console.error('Grup bildirimi kaydedilemedi:', error);
      res.status(500).json({ error: 'Bildirim gönderilemedi' });
    }
  });

  // Gruplar sayfasındaki sıralama: herkese açık gruplar bu ayki toplama göre, birim ve üye sayısı dilimiyle.
  // `groups` ile istenen (kişinin kendi) grupların sırası `mine` içinde döner.
  const { groupRankingService } = createGroupRankingService({
    UserGroup,
    activeUserQuery,
    getGroupCollections,
    groupMonthStatsService,
    normalizeAmountType
  });
  app.get('/api/groups/ranking', async (req, res) => {
    try {
      const size = Object.hasOwn(SIZE_BUCKETS, req.query.size) ? String(req.query.size) : '';
      const unit = ['dakika', 'sayfa'].includes(req.query.unit) ? req.query.unit : '';
      const skip = Math.min(Math.max(Number.parseInt(req.query.skip, 10) || 0, 0), 10000);
      const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 100);
      const groupIds = typeof req.query.groups === 'string'
        ? req.query.groups.split(',').map(id => id.trim()).filter(id => isSafeGroupId(id)).slice(0, 50)
        : [];
      res.json(await groupRankingService.getRanking({ size, unit, skip, limit, groupIds }));
    } catch (error) {
      console.error('Grup sıralaması alınamadı:', error);
      res.status(500).json({ error: 'Sıralama alınamadı' });
    }
  });

  // Grupları listeleme API'si
  app.get('/api/groups', async (req, res) => {
    try {
      const { skip = 0, limit = 12 } = req.query;
      // Arama metni düz metindir: regex özel karakterleri kaçırılır, uzunluk sınırlanır.
      const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 60) : '';
      const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

      // Arama filtresi
      const searchFilter = search ? {
        $or: [
          { groupName: { $regex: escapedSearch, $options: 'i' } },
          { groupId: { $regex: escapedSearch, $options: 'i' } },
          { description: { $regex: escapedSearch, $options: 'i' } }
        ]
      } : {};

      // Keşfet ve arama sonuçlarında gizli (private) grupları hiçbir durumda gösterme
      const visibilityFilter = { visibility: 'public' };

      // Tüm filtreleri birleştir
      const finalFilter = {
        ...searchFilter,
        ...visibilityFilter
      };

      // Grupları getir - rastgele sıralama için
      let groups;
      if (search) {
        // Arama yapılıyorsa normal sıralama
        groups = await UserGroup.find(finalFilter)
          .sort({ createdAt: -1 })
          .skip(Number(skip))
          .limit(Number(limit))
          .lean();
      } else {
        // Arama yapılmıyorsa MongoDB'nin kendi rastgele sıralama özelliğini kullan
        // Bu daha performanslı ve gerçek rastgelelik sağlar. Rastgele örnekte skip işlemediği için
        // istemci, zaten yüklediği grupları `exclude` ile bildirir ve sayfalar birbirini tekrarlamaz.
        const exclude = typeof req.query.exclude === 'string'
          ? req.query.exclude.split(',').map(id => id.trim()).filter(Boolean).slice(0, 300)
          : [];
        groups = await UserGroup.aggregate([
          { $match: exclude.length ? { ...finalFilter, groupId: { $nin: exclude } } : finalFilter },
          { $sample: { size: Number(limit) } }
        ]);
      }

      // Toplam grup sayısını al
      const total = await UserGroup.countDocuments(finalFilter);

      // Üye sayısı ve "bu ay" özeti yanıtta gelir; istemci grup başına ayrı istek atmaz.
      const withCounts = await Promise.all(groups.map(async group => {
        let memberCount = 0;
        try {
          const { users } = getGroupCollections(group.groupId);
          memberCount = await users.countDocuments(activeUserQuery());
        } catch (error) {
          console.error(`Üye sayısı alınamadı (${group.groupId}):`, error);
        }
        let monthStats = null;
        try {
          monthStats = groupMonthStatsService
            ? await groupMonthStatsService.getGroupMonthStats(group.groupId)
            : null;
        } catch (error) {
          console.error(`Grup aylık özeti alınamadı (${group.groupId}):`, error);
        }
        return { ...group, memberCount, monthStats };
      }));

      res.json({ groups: withCounts, total });
    } catch (error) {
      console.error('Error fetching groups:', error);
      res.status(500).json({ error: 'Server error' });
    }
  });

  // Grup oluşturma endpoint'i
  app.post('/api/groups', accountCreationLimiter, uploadGroupImage.fields([
    { name: 'groupImage', maxCount: 1 },
    { name: 'adminProfileImage', maxCount: 1 }
  ]), requireValidUploadedImages, async (req, res) => {
    let finalGroupId = null;
    let createdGroupRecordId = null;
    let uploadedGroupImageUrl = null;
    let uploadedAdminProfileImageUrl = null;
    let createdAccountId = null;

    try {
      const {
        groupName,
        description,
        adminUserName,
        adminName,
        adminPassword,
        visibility,
        amountType,
        selectedGroupAvatarPath,
        selectedAdminAvatarPath
      } = req.body;

      // Girişli hesap grubu kendisi kurar ve yönetici olur. Girişsizken (eski form) yönetici
      // bilgileriyle önce kişisel hesap açılır.
      const sessionAccount = await getSessionAccount(req);
      if (!isValidText(groupName, 40) || !isValidText(description || '', 200, { allowEmpty: true }) ||
          (!sessionAccount && (!isValidText(adminUserName, 40) || !isValidText(adminName, 40)))) {
        return res.status(400).json({ error: 'Grup ve kullanıcı alanlarının uzunluklarını kontrol edin' });
      }
      if (!sessionAccount && !isValidPassword(adminPassword)) {
        return res.status(400).json({ error: 'Şifre 6-40 karakter arasında olmalıdır' });
      }
      if (!sessionAccount && !(await accountService.isUsernameAvailable(adminName))) {
        return res.status(409).json({ error: 'Bu kullanıcı adı alınmış' });
      }
      if (sessionAccount) {
        const createdCount = await UserGroup.countDocuments({ createdByAccountId: String(sessionAccount._id) });
        if (createdCount >= MAX_GROUPS_PER_ACCOUNT) {
          return res.status(409).json({
            code: 'GROUP_LIMIT_REACHED',
            error: `Bir hesapla en fazla ${MAX_GROUPS_PER_ACCOUNT} grup kurabilirsiniz.`
          });
        }
      }
      if (visibility && !['public', 'private'].includes(visibility)) {
        return res.status(400).json({ error: 'Geçersiz grup görünürlüğü' });
      }
      if (amountType !== undefined && !VALID_AMOUNT_TYPES.has(amountType)) {
        return res.status(400).json({ error: 'Geçersiz okuma birimi' });
      }
      if (!isAllowedAvatarPath(selectedGroupAvatarPath, 'groupAvatars') ||
          !isAllowedAvatarPath(selectedAdminAvatarPath, 'userAvatars')) {
        return res.status(400).json({ error: 'Geçersiz avatar seçimi' });
      }

      const baseGroupId = generateGroupId(groupName);
      finalGroupId = isSafeGroupId(baseGroupId) ? baseGroupId : `${baseGroupId}-grup`;
      let counter = 1;
      let existingGroup = await UserGroup.findOne({ groupId: finalGroupId }).lean();
      while (existingGroup) {
        finalGroupId = `${baseGroupId}${counter}`;
        counter++;
        existingGroup = await UserGroup.findOne({ groupId: finalGroupId }).lean();
      }

      let groupImageUrl = null;
      let adminProfileImageUrl = null;

      // Grup resmi işleme
      if (selectedGroupAvatarPath) {
        groupImageUrl = selectedGroupAvatarPath;
      } else if (req.files && req.files.groupImage) {
        try {
          const orig = req.files.groupImage[0].originalname;
          const base = path.parse(normalizeFileName(orig)).name;
          const ext = (path.extname(orig) || '.webp').toLowerCase();
          const fileName = buildDropboxImageFileName({
            prefix: 'grup-resmi',
            groupName,
            groupId: finalGroupId,
            userLabel: sessionAccount ? sessionAccount.username : adminUserName,
            sourceBase: base,
            ext
          });
          const fileBuffer = fs.readFileSync(req.files.groupImage[0].path);
          groupImageUrl = await uploadToDropbox(fileBuffer, fileName, 'groupImages');
          uploadedGroupImageUrl = groupImageUrl;

          // Yerel dosyayı sil
          fs.unlinkSync(req.files.groupImage[0].path);
        } catch (error) {
          console.error('Dropbox grup resmi upload hatası:', error);
        }
      }

      // Admin profil resmi işleme (yalnız yeni hesap açılırken; girişli hesabın resmi değişmez)
      if (sessionAccount) {
        adminProfileImageUrl = null;
      } else if (selectedAdminAvatarPath) {
        adminProfileImageUrl = selectedAdminAvatarPath;
      } else if (req.files && req.files.adminProfileImage) {
        try {
          const orig = req.files.adminProfileImage[0].originalname;
          const base = path.parse(normalizeFileName(orig)).name;
          const ext = (path.extname(orig) || '.jpg').toLowerCase();
          const fileName = buildDropboxImageFileName({
            prefix: 'admin-profil',
            groupName,
            groupId: finalGroupId,
            userLabel: adminUserName,
            sourceBase: base,
            ext
          });
          const fileBuffer = fs.readFileSync(req.files.adminProfileImage[0].path);
          adminProfileImageUrl = await uploadToDropbox(fileBuffer, fileName, 'userImages');
          uploadedAdminProfileImageUrl = adminProfileImageUrl;

          // Yerel dosyayı sil
          fs.unlinkSync(req.files.adminProfileImage[0].path);
        } catch (error) {
          console.error('Dropbox admin profil resmi upload hatası:', error);
          adminProfileImageUrl = "/images/default.png";
        }
      } else {
        adminProfileImageUrl = "/images/default.png";
      }

      const autoMarkUnreadParam = req.body.autoMarkUnread;
      const autoMarkUnread = autoMarkUnreadParam !== undefined ? (autoMarkUnreadParam === 'true' || autoMarkUnreadParam === true) : true;

      // Yeni grup oluştur
      const newGroup = new UserGroup({
        groupName,
        groupId: finalGroupId,
        description: description || '',
        groupImage: groupImageUrl,
        visibility: visibility || 'public',
        amountType: normalizeAmountType(amountType),
        readingEditPolicy: READING_EDIT_POLICY_ALL,
        autoMarkUnread,
        inactiveMemberAction: INACTIVE_MEMBER_ACTION_NONE,
        createdByAccountId: sessionAccount ? String(sessionAccount._id) : null,
        createdAt: new Date()
      });

      await newGroup.save();
      createdGroupRecordId = newGroup._id;

      // Kuran hesap grubun yöneticisi olur.
      let adminAccount = sessionAccount;
      if (!adminAccount) {
        adminAccount = await accountService.createAccount({
          username: adminName,
          password: adminPassword,
          name: adminUserName,
          profileImage: adminProfileImageUrl,
          legacyUsername: true
        });
        createdAccountId = adminAccount._id;
        await UserGroup.updateOne({ _id: newGroup._id }, { createdByAccountId: String(adminAccount._id) });
      }
      const { readingStatuses } = getGroupCollections(finalGroupId);
      const defaultUser = await membershipService.addMember(finalGroupId, adminAccount, { authority: 'admin' });

      // Varsayılan kullanıcının bugünkü okuma durumunu "okudum" olarak kaydet
      const todayStr = istanbulDateKey();

      const defaultReadingStatus = new readingStatuses({
        userId: defaultUser._id.toString(),
        date: todayStr,
        status: "okudum",
        amount: 10
      });
      await defaultReadingStatus.save();

      // Yeni grup için index'leri oluştur
      await createIndexesForGroup(finalGroupId);

      if (!sessionAccount) await signInSession(req, adminAccount);

      await logSiteActivity({
        action: 'grup_oluşturma',
        req,
        groupId: finalGroupId,
        deviceInfo: req.body?.deviceInfo
      });

      res.status(201).json({ success: true, group: newGroup, userId: defaultUser._id });
    } catch (error) {
      console.error('Error creating group:', error);

      if (finalGroupId && createdGroupRecordId) {
        await membershipService.removeGroupFromAllAccounts(finalGroupId).catch(cleanupError =>
          console.error('Başarısız grup oluşturmanın hesap dizini temizlenemedi:', cleanupError)
        );
      }
      if (createdAccountId) {
        await Account.deleteOne({ _id: createdAccountId }).catch(cleanupError =>
          console.error('Başarısız grup oluşturmanın hesabı silinemedi:', cleanupError)
        );
      }
      if (error?.status && error?.code && error.status < 500) {
        await removeUploadedFiles(req).catch(() => {});
        return res.status(error.status).json({ code: error.code, error: error.message });
      }

      try {
        await rollbackGroupCreation({
          groupId: finalGroupId,
          groupRecordId: createdGroupRecordId,
          uploadedGroupImageUrl,
          uploadedAdminProfileImageUrl
        });
      } catch (rollbackError) {
        console.error('Grup oluşturma geri alınamadı:', rollbackError);
      }

      await removeUploadedFiles(req).catch(cleanupError =>
        console.error('Grup oluşturma geçici dosyaları temizlenemedi:', cleanupError)
      );
      res.status(500).json({ error: 'Grup oluşturulurken bir hata oluştu' });
    }
  });

  // Grup üye sayısını getirme endpoint'i
  app.get('/api/groups/:groupId/member-count', requireReadableGroup, async (req, res) => {
    try {
      const { groupId } = req.params;

      // Grup var mı kontrol et
      const group = await UserGroup.findOne({ groupId }).lean();
      if (!group) {
        return res.status(404).json({ error: 'Grup bulunamadı' });
      }

      // Dinamik koleksiyonu al
      const { users } = getGroupCollections(groupId);

      // Kullanıcı sayısını al
      const count = await users.countDocuments(activeUserQuery());

      res.json({ count });
    } catch (error) {
      console.error('Error fetching member count:', error);
      res.status(500).json({ error: 'Server error' });
    }
  });

  // Grup ayarlarını güncelleme endpoint'i
  app.post('/api/update-group/:groupId', requireGroupAdmin, async (req, res) => {
    try {
      const { groupId } = req.params;
      const { groupName, description, visibility, amountType, autoMarkUnread, inactiveMemberAction } = req.body;
      if (!isValidText(groupName, 40) || !isValidText(description || '', 200, { allowEmpty: true }) ||
          !['public', 'private'].includes(visibility) ||
          (amountType !== undefined && !VALID_AMOUNT_TYPES.has(amountType)) ||
          (inactiveMemberAction !== undefined && !VALID_INACTIVE_MEMBER_ACTIONS.has(inactiveMemberAction))) {
        return res.status(400).json({ error: 'Grup bilgileri geçersiz' });
      }

      // Grup var mı kontrol et
      const group = await UserGroup.findOne({ groupId }).lean();
      if (!group) {
        return res.status(404).json({ error: 'Grup bulunamadı' });
      }

      const updateFields = {
        groupName: groupName || group.groupName,
        description: description || group.description,
        visibility: visibility || group.visibility,
        amountType: normalizeAmountType(amountType || group.amountType)
      };
      if (autoMarkUnread !== undefined) {
        updateFields.autoMarkUnread = (autoMarkUnread === 'true' || autoMarkUnread === true);
      }
      if (inactiveMemberAction !== undefined) {
        updateFields.inactiveMemberAction = inactiveMemberAction;
      }

      // Grup bilgilerini güncelle
      const updatedGroup = await UserGroup.findOneAndUpdate(
        { groupId },
        updateFields,
        { returnDocument: 'after' }
      );

      res.json({ success: true, group: updatedGroup });
    } catch (error) {
      console.error('Error updating group:', error);
      res.status(500).json({ error: 'Server error' });
    }
  });

  // Okuma birimini diğer grup ayarlarından bağımsız güncelle.
  app.post('/api/update-group-amount-type/:groupId', requireGroupAdmin, async (req, res) => {
    try {
      const { groupId } = req.params;
      const { amountType } = req.body;
      if (!VALID_AMOUNT_TYPES.has(amountType)) {
        return res.status(400).json({ error: 'Geçersiz okuma birimi' });
      }

      const updatedGroup = await UserGroup.findOneAndUpdate(
        { groupId },
        { amountType },
        { returnDocument: 'after' }
      );
      if (!updatedGroup) {
        return res.status(404).json({ error: 'Grup bulunamadı' });
      }

      res.json({ success: true, group: updatedGroup });
    } catch (error) {
      console.error('Okuma birimi güncellenemedi:', error);
      res.status(500).json({ error: 'Okuma birimi güncellenemedi' });
    }
  });

  // Üyelerin haftalık tabloda düzenleyebileceği tarih aralığını güncelle.
  app.post('/api/update-reading-edit-policy/:groupId', requireGroupAdmin, async (req, res) => {
    try {
      const { groupId } = req.params;
      const { readingEditPolicy } = req.body;
      if (!VALID_READING_EDIT_POLICIES.has(readingEditPolicy)) {
        return res.status(400).json({ error: 'Geçersiz düzenleme aralığı' });
      }

      const updatedGroup = await UserGroup.findOneAndUpdate(
        { groupId },
        { readingEditPolicy },
        { returnDocument: 'after' }
      );
      if (!updatedGroup) {
        return res.status(404).json({ error: 'Grup bulunamadı' });
      }

      res.json({ success: true, group: updatedGroup });
    } catch (error) {
      console.error('Okuma düzenleme aralığı güncellenemedi:', error);
      res.status(500).json({ error: 'Okuma düzenleme aralığı güncellenemedi' });
    }
  });

  // Grup kapağının arka planı (yalnız yönetici): renk, hazır fotoğraf, grup resmi ya da yüklenen kapak.
  app.post('/api/update-group-hero-theme/:groupId', requireGroupAdmin, async (req, res) => {
    try {
      const { groupId } = req.params;
      const { heroTheme } = req.body || {};
      if (!isValidHeroTheme(heroTheme)) {
        return res.status(400).json({ error: 'Geçersiz kapak arka planı' });
      }
      const pictureKey = heroPictureKey(heroTheme);
      if (pictureKey && !fs.existsSync(path.join(publicPath, 'images', 'share-backgrounds', `${pictureKey}.webp`))) {
        return res.status(400).json({ error: 'Geçersiz kapak arka planı' });
      }

      // Yüklenen kapak yalnız "yuklenen" seçiliyken tutulur: başka bir arka plan seçilince resim kayıttan ve
      // Dropbox'tan silinir (grup belgesinde yalnız kullanılan arka plan kalır).
      const usesUpload = heroTheme === HERO_UPLOADED_THEME;
      const filter = usesUpload ? { groupId, heroImage: { $type: 'string' } } : { groupId };
      const update = usesUpload ? { heroTheme } : { heroTheme, heroImage: null };
      const previousGroup = await UserGroup.findOneAndUpdate(filter, update, { returnDocument: 'before' }).lean();
      if (!previousGroup) {
        return res.status(usesUpload ? 400 : 404).json({
          error: usesUpload ? 'Önce bir kapak resmi yükleyin' : 'Grup bulunamadı'
        });
      }

      if (!usesUpload && isDropboxHostedUrl(previousGroup.heroImage)) {
        deleteGroupCoverFromDropboxByUrl(previousGroup.heroImage).catch(err =>
          console.error('Kullanılmayan kapak resmi silme hatası:', err)
        );
      }

      res.json({ success: true, heroTheme: normalizeHeroTheme(heroTheme), heroImage: usesUpload ? previousGroup.heroImage : null });
    } catch (error) {
      console.error('Kapak arka planı güncellenemedi:', error);
      res.status(500).json({ error: 'Kapak arka planı güncellenemedi' });
    }
  });

  // Kapak için yüklenen resim: WebP'ye çevrilip (en uzun kenar 1920px) Dropbox /groupCover'a konur,
  // kapak "yuklenen" olur; önceki kapak resmi Dropbox'tan silinir.
  app.post('/api/update-group-hero-image/:groupId', requireGroupAdmin, uploadGroupImage.single('heroImage'), requireValidUploadedImages, async (req, res) => {
    let newImageUrl = null;
    let imageSaved = false;
    try {
      const { groupId } = req.params;
      const group = await UserGroup.findOne({ groupId }).lean();
      if (!group) return res.status(404).json({ error: 'Grup bulunamadı' });
      if (!req.file) return res.status(400).json({ error: 'Kapak resmi seçilmedi' });

      const webpPath = path.join(publicPath, 'groupImages', `hero-${Date.now()}-${Math.round(Math.random() * 1E9)}.webp`);
      const converted = await convertToWebP(req.file.path, webpPath, { maxSize: 1920 });
      try {
        const dropboxName = buildDropboxImageFileName({
          prefix: 'grup-kapagi',
          groupName: group.groupName,
          groupId,
          userLabel: 'kapak',
          sourceBase: path.parse(req.file.originalname).name,
          ext: converted ? '.webp' : (path.extname(req.file.originalname) || '.jpg').toLowerCase()
        });
        newImageUrl = await uploadToDropbox(fs.readFileSync(converted ? webpPath : req.file.path), dropboxName, GROUP_COVER_FOLDER);
      } finally {
        if (converted) await unlinkWithRetry(webpPath);
      }

      const updatedGroup = await UserGroup.findOneAndUpdate(
        { groupId },
        { heroImage: newImageUrl, heroTheme: HERO_UPLOADED_THEME },
        { returnDocument: 'after' }
      );
      if (!updatedGroup) throw new Error('Grup güncelleme sırasında silindi');
      imageSaved = true;

      if (isDropboxHostedUrl(group.heroImage) && group.heroImage !== newImageUrl) {
        deleteGroupCoverFromDropboxByUrl(group.heroImage).catch(err =>
          console.error('Eski kapak resmi silme hatası:', err)
        );
      }

      res.json({ success: true, heroImage: newImageUrl, heroTheme: HERO_UPLOADED_THEME });
    } catch (error) {
      if (newImageUrl && !imageSaved) {
        await deleteGroupCoverFromDropboxByUrl(newImageUrl).catch(cleanupError =>
          console.error('Kaydedilemeyen kapak resmi temizlenemedi:', cleanupError)
        );
      }
      console.error('Kapak resmi yüklenemedi:', error);
      res.status(500).json({ error: 'Kapak resmi yüklenemedi' });
    }
  });

  // Yüklenen kapak resmini kaldırır; kapak o resimdeyse grup resmine (varsayılan) döner.
  app.post('/api/remove-group-hero-image/:groupId', requireGroupAdmin, async (req, res) => {
    try {
      const { groupId } = req.params;
      const group = await UserGroup.findOne({ groupId }).lean();
      if (!group) return res.status(404).json({ error: 'Grup bulunamadı' });

      const update = { heroImage: null };
      if (group.heroTheme === HERO_UPLOADED_THEME) update.heroTheme = DEFAULT_HERO_THEME;
      const updatedGroup = await UserGroup.findOneAndUpdate({ groupId }, update, { returnDocument: 'after' });

      if (isDropboxHostedUrl(group.heroImage)) {
        deleteGroupCoverFromDropboxByUrl(group.heroImage).catch(err =>
          console.error('Kapak resmi silme hatası:', err)
        );
      }

      res.json({ success: true, heroTheme: normalizeHeroTheme(updatedGroup && updatedGroup.heroTheme) });
    } catch (error) {
      console.error('Kapak resmi kaldırılamadı:', error);
      res.status(500).json({ error: 'Kapak resmi kaldırılamadı' });
    }
  });

  // Zamanlanmış grup ayarlarını diğer grup alanlarından bağımsız güncelle.
  app.post('/api/update-group-automation/:groupId', requireGroupAdmin, async (req, res) => {
    try {
      const { groupId } = req.params;
      const { autoMarkUnread, inactiveMemberAction } = req.body;

      if (typeof autoMarkUnread !== 'boolean' ||
          !VALID_INACTIVE_MEMBER_ACTIONS.has(inactiveMemberAction)) {
        return res.status(400).json({ error: 'Zamanlanmış grup ayarları geçersiz' });
      }

      const updatedGroup = await UserGroup.findOneAndUpdate(
        { groupId },
        { autoMarkUnread, inactiveMemberAction },
        { returnDocument: 'after' }
      );
      if (!updatedGroup) {
        return res.status(404).json({ error: 'Grup bulunamadı' });
      }

      res.json({ success: true, group: updatedGroup });
    } catch (error) {
      console.error('Zamanlanmış grup ayarları güncellenemedi:', error);
      res.status(500).json({ error: 'Zamanlanmış grup ayarları güncellenemedi' });
    }
  });

  // Grup resmini güncelleme endpoint'i
  app.post('/api/update-group-image/:groupId', requireGroupAdmin, uploadGroupImage.single('groupImage'), requireValidUploadedImages, async (req, res) => {
    let newImageUrl = null;
    let imageSaved = false;
    try {
      const { groupId } = req.params;

      // Grup var mı kontrol et
      const group = await UserGroup.findOne({ groupId }).lean();
      if (!group) {
        return res.status(404).json({ error: 'Grup bulunamadı' });
      }

      if (!req.file) {
        return res.status(400).json({ error: 'No image file provided' });
      }

      // Yeni resmi işle: WebP'ye dönüştür -> Dropbox'a gönder
      try {
        const originalFileName = req.file.originalname;
        const baseFileName = path.parse(originalFileName).name;

        // 1. Adım: Multer tarafından zaten public/groupImages klasörüne kaydedildi
        const tempPath = req.file.path;

        // 2. Adım: WebP formatına dönüştür
        const webpFileName = `${Date.now()}-${baseFileName}.webp`;
        const webpPath = path.join(publicPath, 'groupImages', webpFileName);
        const conversionSuccess = await convertToWebP(tempPath, webpPath);

        if (conversionSuccess) {
          // 3. Adım: WebP dosyasını Dropbox'a yükle
          const fileBuffer = fs.readFileSync(webpPath);
          const dropboxName = buildDropboxImageFileName({
            prefix: 'grup-resmi',
            groupName: group.groupName,
            groupId,
            userLabel: 'gorsel',
            sourceBase: baseFileName,
            ext: '.webp'
          });
          newImageUrl = await uploadToDropbox(fileBuffer, dropboxName, 'groupImages');

          // 4. Adım: Yerel dosyaları temizle
          if (!(await unlinkWithRetry(tempPath))) {
            console.log('⚠️ Geçici dosya silinemedi:', tempPath);
          }
          if (!(await unlinkWithRetry(webpPath))) {
            console.log('⚠️ WebP dosya silinemedi:', webpPath);
          }
        } else {
          // Dönüştürme başarısızsa orijinal dosyayı kullan
          const fileBuffer = fs.readFileSync(tempPath);
          const dropboxName = buildDropboxImageFileName({
            prefix: 'grup-resmi',
            groupName: group.groupName,
            groupId,
            userLabel: 'gorsel',
            sourceBase: baseFileName,
            ext: (path.extname(originalFileName) || '.jpg').toLowerCase()
          });
          newImageUrl = await uploadToDropbox(fileBuffer, dropboxName, 'groupImages');

          // Geçici dosyayı temizle
          try {
            if (fs.existsSync(tempPath)) {
              fs.unlinkSync(tempPath);
            }
          } catch (unlinkError) {
            console.log('⚠️ Geçici dosya silinemedi:', tempPath);
          }
        }

        // Geçici multer dosyasını temizle
        try {
          if (fs.existsSync(req.file.path)) {
            fs.unlinkSync(req.file.path);
          }
        } catch (unlinkError) {
          console.log('⚠️ Multer geçici dosya silinemedi:', req.file.path);
        }

      } catch (error) {
        console.error('Dropbox grup resmi upload hatası:', error);
        throw error;
      }

      // Grup resmini güncelle
      const updatedGroup = await UserGroup.findOneAndUpdate(
        { groupId },
        { groupImage: newImageUrl },
        { returnDocument: 'after' }
      );
      if (!updatedGroup) throw new Error('Grup güncelleme sırasında silindi');
      imageSaved = true;

      if (isDropboxHostedUrl(group.groupImage)) {
        deleteGroupImageFromDropboxByUrl(group.groupImage).catch(err =>
          console.error('Eski grup resmi silme hatası:', err)
        );
      }

      res.json({ success: true, imageUrl: newImageUrl, group: updatedGroup });
    } catch (error) {
      if (newImageUrl && !imageSaved) {
        await deleteGroupImageFromDropboxByUrl(newImageUrl).catch(cleanupError =>
          console.error('Kaydedilemeyen yeni grup resmi temizlenemedi:', cleanupError)
        );
      }
      console.error('Error updating group image:', error);
      res.status(500).json({ error: 'Server error' });
    }
  });

  // Grup resmini kaldırma endpoint'i
  app.post('/api/remove-group-image/:groupId', requireGroupAdmin, async (req, res) => {
    try {
      const { groupId } = req.params;

      // Grup var mı kontrol et
      const group = await UserGroup.findOne({ groupId }).lean();
      if (!group) {
        return res.status(404).json({ error: 'Grup bulunamadı' });
      }

      // Grup resmini null yap
      const updatedGroup = await UserGroup.findOneAndUpdate(
        { groupId },
        { groupImage: null },
        { returnDocument: 'after' }
      );

      if (isDropboxHostedUrl(group.groupImage)) {
        deleteGroupImageFromDropboxByUrl(group.groupImage).catch(err =>
          console.error('Grup resmi silme hatası:', err)
        );
      }

      res.json({ success: true, group: updatedGroup });
    } catch (error) {
      console.error('Error removing group image:', error);
      res.status(500).json({ error: 'Server error' });
    }
  });

  // Hazır avatar listesi endpoint'i
  app.get('/api/group-avatars', (req, res) => {
    try {
      const avatarDir = path.join(publicPath, 'groupAvatars');

      if (!fs.existsSync(avatarDir)) {
        return res.json([]);
      }

      const files = fs.readdirSync(avatarDir);
      const avatars = files
        .filter(file => /\.(jpg|jpeg|png|gif|webp)$/i.test(file))
        .map(file => ({
          name: file,
          path: `/groupAvatars/${file}`
        }));

      res.json(avatars);
    } catch (error) {
      console.error('Avatar listesi yükleme hatası:', error);
      res.status(500).json({ error: 'Server error' });
    }
  });

  // Hazır avatar ile grup resmini güncelleme endpoint'i
  app.post('/api/update-group-image-from-avatar/:groupId', requireGroupAdmin, async (req, res) => {
    try {
      const { groupId } = req.params;
      const { avatarPath } = req.body;
      if (!avatarPath || !isAllowedAvatarPath(avatarPath, 'groupAvatars')) {
        return res.status(400).json({ error: 'Geçersiz avatar seçimi' });
      }

      // Grup var mı kontrol et
      const group = await UserGroup.findOne({ groupId }).lean();
      if (!group) {
        return res.status(404).json({ error: 'Grup bulunamadı' });
      }

      // Avatar dosyasının varlığını kontrol et
      const avatarFilePath = path.join(publicPath, avatarPath.slice(1));
      if (!fs.existsSync(avatarFilePath)) {
        return res.status(404).json({ error: 'Avatar dosyası bulunamadı' });
      }

      // Hazır avatar için yerel path'i kullan (Dropbox'a yükleme yok)
      const newImageUrl = avatarPath;

      // Grup resmini güncelle
      const updatedGroup = await UserGroup.findOneAndUpdate(
        { groupId },
        { groupImage: newImageUrl },
        { returnDocument: 'after' }
      );

      if (isDropboxHostedUrl(group.groupImage)) {
        deleteGroupImageFromDropboxByUrl(group.groupImage).catch(err =>
          console.error('Eski grup resmi silme hatası:', err)
        );
      }

      console.log(`✅ Avatar seçimi: ${newImageUrl} (Dropbox'a yüklenmedi)`);

      res.json({ success: true, imageUrl: newImageUrl, group: updatedGroup });
    } catch (error) {
      console.error('Error updating group image from avatar:', error);
      res.status(500).json({ error: 'Server error' });
    }
  });

  // Grup silme endpoint'i
  app.delete('/api/delete-group/:groupId', requireGroupAdmin, async (req, res) => {
    try {
      const { groupId } = req.params;

      // Grup var mı kontrol et
      const group = await UserGroup.findOne({ groupId }).lean();
      if (!group) {
        return res.status(404).json({ error: 'Grup bulunamadı' });
      }

      const deletionActor = await resolveLogActor(req, groupId);

      // Dropbox temizliği başarısızsa grup kaydını silme; yönetici tekrar deneyebilsin.
      // Profil resimleri artık hesabındır; grup silinince yalnız grup görselleri silinir.
      await deleteGroupDropboxImages(group, []);
      await dropGroupCollections(groupId);
      await UserGroup.findOneAndDelete({ groupId });
      await membershipService.removeGroupFromAllAccounts(groupId);
      await invitationService.cleanupGroup(groupId);

      await logSiteActivity({
        action: 'grup_silme',
        req,
        groupId,
        deviceInfo: req.body?.deviceInfo,
        actor: deletionActor
      }).catch(error => console.error('Grup silme etkinliği kaydedilemedi:', error));

      res.json({ success: true, message: 'Grup başarıyla silindi' });
    } catch (error) {
      console.error('Grup silme hatası:', error);
      res.status(500).json({ error: 'Server error', message: error.message });
    }
  });


}

module.exports = {
  registerGroupRoutes
};
