'use strict';

const mongoose = require('mongoose');

// Kişisel hesap: kimlik tek yerde durur, bir hesap birden çok gruba üye olabilir.
// Üyeliğin kendisi (yetki, aktiflik, okuma hedefi…) users_<groupId> dokümanındadır ve o dokümanın
// _id'si hesabın _id'sidir; böylece readingstatuses_/cetele_ kayıtlarındaki userId = hesap kimliği.
// `groups` yalnızca "hangi gruplardayım" dizinidir (Sayfam tek sorguyla açılsın diye);
// yalnız modules/accounts/membership.service.js değiştirir.
const accountGroupSchema = new mongoose.Schema({
  groupId: { type: String, required: true },
  joinedAt: { type: Date, default: Date.now }
}, { _id: false });

const accountSchema = new mongoose.Schema({
  username: { type: String, required: true },
  // Tekil, büyük/küçük harf duyarsız karşılaştırma anahtarı (account-username.js usernameKey).
  usernameLower: { type: String, required: true },
  // bcrypt özeti; yalnız Google ile açılmış hesapta null.
  passwordHash: { type: String, default: null },
  // Google hesabının değişmez kimliği (ID token `sub`); e-posta değişse de hesap bulunur.
  googleSub: { type: String, default: undefined },
  // Yalnız Google'dan gelen, doğrulanmış e-posta (küçük harf).
  email: { type: String, default: undefined },
  name: { type: String, default: '' },
  profileImage: { type: String, default: '/images/default.png' },
  // Site yönetimi (admin.html, erişim/giriş kayıtları).
  groups: { type: [accountGroupSchema], default: [] },
  // Kullanıcı adı en son ne zaman değişti (sık değişikliği sınırlamak için).
  usernameChangedAt: { type: Date, default: null },
  // Google ile ilk girişte kullanıcı adı kişiye onaylatılana kadar true.
  usernamePending: { type: Boolean, default: false },
  lastLoginAt: { type: Date, default: null },
  // Hesabın tek giriş serisi: Sayfam'ın açıldığı ardışık gün sayısı ve en son sayıldığı gün
  // (İstanbul saatine göre YYYY-MM-DD). account-streak.service.js günceller.
  loginStreak: { type: Number, default: 0 },
  loginStreakDate: { type: String, default: null },
  // En uzun giriş serisi ve son sayılan günler (en fazla 14, eskiden yeniye; Sayfam'daki Giriş serisi paneli).
  longestLoginStreak: { type: Number, default: 0 },
  loginDays: { type: [String], default: undefined },
  createdAt: { type: Date, default: Date.now }
}, { minimize: false });

accountSchema.index({ usernameLower: 1 }, { unique: true, name: 'uniq_username_lower' });
accountSchema.index(
  { googleSub: 1 },
  { unique: true, name: 'uniq_google_sub', partialFilterExpression: { googleSub: { $type: 'string' } } }
);
accountSchema.index(
  { email: 1 },
  { unique: true, name: 'uniq_email', partialFilterExpression: { email: { $type: 'string' } } }
);
accountSchema.index({ 'groups.groupId': 1 }, { name: 'idx_groups_group_id' });

const Account = mongoose.models.Account || mongoose.model('Account', accountSchema, 'accounts');

// Bir hesabın en fazla bu kadar grubu olabilir (Sayfam ve özet sorguları sınırlı kalsın).
const MAX_ACCOUNT_GROUPS = 30;

// Hesaba eşitlenen kişisel veri (account-data.routes.js, istemci shared/account-sync.js).
// Anahtar → en büyük JSON boyutu (bayt).
const ACCOUNT_DATA_LIMITS = Object.freeze({
  videos: 1500 * 1024,
  'video-comment-author': 2 * 1024,
  'tefekkur-favorites': 400 * 1024,
  'articles-saved': 400 * 1024,
  'tefekkur-kuran': 64 * 1024,
  'tefekkur-ilahi': 256 * 1024,
  // Siyer, Dört Halife, Riyazüs Salihin, Kırmızı Asa, Risale-i Nur kitapları ve Yaratılış Mucizeleri: 1500 kadar bölümün hepsi açılırsa 87 KB tutar.
  'tefekkur-seri': 128 * 1024,
  // Kâinat Kitabı: okunan pencereler (en çok 35 kayıt).
  'tefekkur-pencere': 8 * 1024,
  // Anlık Tefekkür: son gösterilen tefekkür ve günü; biriken hediyeler (video başına bir kayıt).
  'tefekkur-anlik': 512,
  'tefekkur-hediyeler': 16 * 1024,
  // Nur Penceresi: en son izlenen 400 videonun kaldığı yer (istemcide sınırlıdır).
  'tefekkur-nur': 64 * 1024,
  'books-positions': 32 * 1024,
  'books-marks': 512 * 1024,
  'books-collections': 64 * 1024,
  'books-favorites': 8 * 1024,
  'books-time': 4096,
  'articles-recent': 16 * 1024,
  // Tesbihat › Kazalar: sayılar, aylık toplamlar ve en çok 400 geçmiş kaydı.
  kazalar: 128 * 1024,
  // Tesbihat › 5te5 Namaz: son 7 günün işaretleri (gün başına en çok ~130 bayt).
  namaz: 4 * 1024,
  // Sayfam › Zinciri Kırma: 10 alışkanlığın her günü işaretlense yılda ~13 KB tutar.
  zincir: 128 * 1024,
  // Alışkanlık hatırlatması: en çok 30 grubun saati ve metni (120 karakter).
  'habit-reminders': 16 * 1024,
  'cookie-consent': 1024
});

const accountDataSchema = new mongoose.Schema({
  accountId: { type: String, required: true },
  key: { type: String, required: true },
  data: { type: mongoose.Schema.Types.Mixed, default: null },
  updatedAt: { type: Date, default: Date.now }
}, { minimize: false });
accountDataSchema.index({ accountId: 1, key: 1 }, { unique: true, name: 'uniq_account_key' });

const AccountData = mongoose.models.AccountData || mongoose.model('AccountData', accountDataSchema, 'account_data');

module.exports = {
  ACCOUNT_DATA_LIMITS,
  Account,
  AccountData,
  MAX_ACCOUNT_GROUPS,
  accountSchema
};
