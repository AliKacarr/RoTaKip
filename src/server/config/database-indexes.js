'use strict';

const mongoose = require('mongoose');

const { AccessLog, LoginLog, SiteActivityLog } = require('../modules/activity/activity.models');
const { Account, AccountData } = require('../modules/accounts/account.models');
const { UserGroup } = require('../modules/groups/group.models');
const { HabitWidgetToken } = require('../modules/habit-widget/habit-widget.models');
const { GroupInvitation, GroupLink } = require('../modules/invitations/invitation.models');
const { JoinRequest } = require('../modules/join-requests/join-request.models');

// Kullanıcı adıyla davetler ve grup davet linkleri (TTL + tekil anahtarlar, invitation.models.js).
async function ensureInvitationIndexes() {
  try {
    await Promise.all([GroupInvitation.createIndexes(), GroupLink.createIndexes()]);
  } catch (error) {
    console.error('davet index hatası:', error.message);
  }
}

// Android alışkanlık aracının anahtarları (tekil özet + boşta kalma TTL'i, habit-widget.models.js).
async function ensureHabitWidgetIndexes() {
  try {
    await HabitWidgetToken.createIndexes();
  } catch (error) {
    console.error('alışkanlık aracı index hatası:', error.message);
  }
}



async function ensureApplicationIndexes() {
  try {
    await UserGroup.collection.createIndex(
      { groupId: 1 },
      { unique: true, name: 'uniq_group_id' }
    );
  } catch (error) {
    console.error('Benzersiz index hazırlama hatası:', error.message);
  }

}



async function ensureJoinRequestTtlIndex() {
  try {
    await JoinRequest.collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  } catch (err) {
    if (err.code !== 85 && err.code !== 86 && !/already exists/i.test(err.message)) {
      console.error('jointogroups TTL index hatası:', err.message);
      return;
    }
    try {
      await JoinRequest.collection.dropIndex('expiresAt_1');
      await JoinRequest.collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
      console.log('jointogroups TTL index yeniden oluşturuldu');
    } catch (retryErr) {
      console.error('jointogroups TTL index hatası:', retryErr.message);
    }
  }
}

// Makale kategori sayfaları `category` filtresi ve `_id` sırasıyla sayfalanır; okuma sayfası
// makaleyi `slug` ile bulur (scripts/import-article-contents.js verir, kısa ad tekildir).
async function ensureArticleIndexes() {
  try {
    const collection = mongoose.connection.db.collection('articles');
    await collection.createIndex({ category: 1, _id: 1 }, { name: 'articles_category_id' });
    await collection.createIndex(
      { slug: 1 },
      { name: 'articles_slug', unique: true, partialFilterExpression: { slug: { $type: 'string' } } }
    );
  } catch (error) {
    console.error('articles index hatası:', error.message);
  }
}

// Tefekkür ilahileri, kullanıcı önerileri ve bildirimleri video kimliğiyle tekil tutulur.
async function ensureIlahiIndexes() {
  try {
    const db = mongoose.connection.db;
    await Promise.all([
      db.collection('ilahiler').createIndex({ videoId: 1 }, { unique: true, name: 'ilahiler_video_id' }),
      db.collection('ilahi_onerileri').createIndex({ videoId: 1 }, { unique: true, name: 'ilahi_onerileri_video_id' }),
      db.collection('ilahi_bildirimleri').createIndex({ videoId: 1 }, { unique: true, name: 'ilahi_bildirimleri_video_id' })
    ]);
  } catch (error) {
    console.error('ilahi index hatası:', error.message);
  }
}

// Videolar sekmesindeki site yorumları, yorum tepkileri ve takma adlı yorum yazarları.
// (YouTube yorumları `video_yorumlari` koleksiyonundadır; onu dışarıdaki süreç yönetir.)
async function ensureVideoCommentIndexes() {
  try {
    const db = mongoose.connection.db;
    await Promise.all([
      db.collection('video_kullanici_yorumlari').createIndex(
        { videoId: 1, ustYorumId: 1, olusturmaTarihi: -1 },
        { name: 'video_kullanici_yorumlari_video' }
      ),
      db.collection('video_kullanici_yorumlari').createIndex({ yazarId: 1 }, { name: 'video_kullanici_yorumlari_yazar' }),
      db.collection('video_yorum_begenileri').createIndex(
        { yorumId: 1, yazarId: 1 },
        { unique: true, name: 'video_yorum_begenileri_yorum_yazar' }
      ),
      db.collection('video_yorum_begenileri').createIndex({ videoId: 1, yorumId: 1 }, { name: 'video_yorum_begenileri_video' }),
      db.collection('video_yorum_bildirimleri').createIndex(
        { yorumId: 1, yazarId: 1 },
        { unique: true, name: 'video_yorum_bildirimleri_yorum_yazar' }
      ),
      db.collection('video_yorum_yazarlari').createIndex({ yazarId: 1 }, { unique: true, name: 'video_yorum_yazarlari_id' }),
      db.collection('video_yorum_yazarlari').createIndex({ tokenHash: 1 }, { unique: true, name: 'video_yorum_yazarlari_token' })
    ]);
  } catch (error) {
    console.error('video yorum index hatası:', error.message);
  }
}

// Kişisel hesaplar: tekil kullanıcı adı / Google kimliği / e-posta ve grup dizini (account.models.js).
// Katılma istekleri girişli hesapta accountId ile aranır.
async function ensureAccountIndexes() {
  try {
    await Promise.all([Account.createIndexes(), AccountData.createIndexes()]);
    await JoinRequest.collection.createIndex({ groupId: 1, accountId: 1, status: 1 }, { name: 'idx_group_account_status' });
  } catch (error) {
    console.error('accounts index hatası:', error.message);
  }
}

// Giriş/erişim/site eylem kayıtları 30 gün sonra Mongo tarafından silinir (koleksiyonlar şişmesin).
// `timestamp` üzerinde TTL dışı bir index zaten varsa (çakışma) TTL'siz olanı silip yeniden kurar.
const ACTIVITY_LOG_TTL_SECONDS = 30 * 24 * 60 * 60;

async function ensureActivityLogTtlIndexes() {
  const models = [AccessLog, LoginLog, SiteActivityLog];
  await Promise.all(models.map(async (model) => {
    const collection = model.collection;
    const name = `${collection.collectionName}_timestamp_ttl`;
    try {
      await collection.createIndex({ timestamp: 1 }, { name, expireAfterSeconds: ACTIVITY_LOG_TTL_SECONDS });
    } catch (error) {
      if (error.code !== 85 && error.code !== 86) {
        console.error(`${collection.collectionName} TTL index hatası:`, error.message);
        return;
      }
      try {
        const existing = (await collection.indexes()).find(
          (index) => index.key && Object.keys(index.key).length === 1 && index.key.timestamp === 1
        );
        if (existing) await collection.dropIndex(existing.name);
        await collection.createIndex({ timestamp: 1 }, { name, expireAfterSeconds: ACTIVITY_LOG_TTL_SECONDS });
      } catch (retryError) {
        console.error(`${collection.collectionName} TTL index hatası:`, retryError.message);
      }
    }
  }));
}

// Sunucu hata günlüğü (modules/system/error-log.service.js) 7 gün tutulur.
async function ensureErrorLogIndexes() {
  try {
    await mongoose.connection.db.collection('server_errors').createIndex(
      { lastAt: 1 },
      { name: 'server_errors_ttl', expireAfterSeconds: 7 * 24 * 60 * 60 }
    );
  } catch (error) {
    console.error('server_errors index hatası:', error.message);
  }
}

async function initializeDatabaseIndexes() {
  await Promise.all([
    ensureActivityLogTtlIndexes(),
    ensureErrorLogIndexes(),
    ensureAccountIndexes(),
    ensureArticleIndexes(),
    ensureIlahiIndexes(),
    ensureVideoCommentIndexes(),
    ensureApplicationIndexes(),
    ensureInvitationIndexes(),
    ensureHabitWidgetIndexes(),
    ensureJoinRequestTtlIndex()
  ]);
}




module.exports = {
  initializeDatabaseIndexes
};
