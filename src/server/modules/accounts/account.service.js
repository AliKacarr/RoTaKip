'use strict';

const bcrypt = require('bcrypt');
const mongoose = require('mongoose');

const {
  suggestUsernameBase,
  usernameKey,
  validateLegacyUsername,
  validateNewUsername
} = require('./account-username');
const { currentLoginStreak } = require('./account-streak.service');

const BCRYPT_COST = 12;
// Yeni şifreler (kayıt, şifre değiştirme). bcrypt 72 bayttan sonrasını yok saydığı için üst sınır 72.
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 72;
const DEFAULT_PROFILE_IMAGE = '/images/default.png';
const NAME_MAX_LENGTH = 40;

class AccountError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function validateNewPassword(password) {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH) {
    return `Şifre en az ${PASSWORD_MIN_LENGTH} karakter olmalıdır`;
  }
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_LENGTH) {
    return `Şifre en fazla ${PASSWORD_MAX_LENGTH} karakter olabilir`;
  }
  return null;
}

function normalizeName(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, NAME_MAX_LENGTH) : '';
}

function normalizeEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

// Kullanıcı adı en sık 3 günde bir değiştirilebilir (otomatik verilen ad, usernamePending, bu sınıra takılmaz).
const USERNAME_CHANGE_COOLDOWN_MS = 3 * 24 * 60 * 60 * 1000;

// Sonraki değiştirme zamanı (Date); şimdi değiştirilebiliyorsa null.
function usernameNextChangeAt(account, now = Date.now()) {
  if (!account || account.usernamePending || !account.usernameChangedAt) return null;
  const next = new Date(new Date(account.usernameChangedAt).getTime() + USERNAME_CHANGE_COOLDOWN_MS);
  return next.getTime() > now ? next : null;
}

function isDuplicateKeyError(error) {
  return error?.code === 11000;
}

// İstemciye dönen hesap bilgisi (şifre özeti ve Google kimliği hiç dönmez).
function publicAccount(account) {
  if (!account) return null;
  return {
    _id: String(account._id),
    username: account.username,
    name: account.name || account.username,
    profileImage: account.profileImage || DEFAULT_PROFILE_IMAGE,
    email: account.email || null,
    hasPassword: Boolean(account.passwordHash),
    hasGoogle: Boolean(account.googleSub),
    usernamePending: Boolean(account.usernamePending),
    usernameNextChangeAt: usernameNextChangeAt(account)?.toISOString() || null,
    groupIds: (account.groups || []).map(group => group.groupId),
    loginStreak: currentLoginStreak(account),
    createdAt: account.createdAt || null
  };
}

function createAccountService({ Account, getGroupCollections }) {
  async function hashPassword(password) {
    return bcrypt.hash(password, BCRYPT_COST);
  }

  async function verifyPassword(account, password) {
    if (!account?.passwordHash || typeof password !== 'string' || !password) return false;
    try {
      return await bcrypt.compare(password, account.passwordHash);
    } catch (_error) {
      return false;
    }
  }

  async function findAccountById(accountId) {
    const id = String(accountId || '');
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    return Account.findById(id).lean();
  }

  // Giriş alanı: "@" içeriyorsa e-posta, değilse kullanıcı adı olarak aranır.
  async function findAccountByLogin(login) {
    if (typeof login !== 'string' || !login.trim()) return null;
    if (login.includes('@')) {
      const email = normalizeEmail(login);
      return email ? Account.findOne({ email }).lean() : null;
    }
    const key = usernameKey(login);
    return key ? Account.findOne({ usernameLower: key }).lean() : null;
  }

  async function isUsernameAvailable(username, exceptAccountId = null) {
    const key = usernameKey(username);
    if (!key) return false;
    const existing = await Account.findOne({ usernameLower: key }).select('_id').lean();
    return !existing || (exceptAccountId && String(existing._id) === String(exceptAccountId));
  }

  async function generateUniqueUsername(source) {
    const base = suggestUsernameBase(source);
    if (await isUsernameAvailable(base)) return base;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const digits = attempt < 10 ? 2 : 4;
      const candidate = `${base}${Math.floor(Math.random() * 10 ** digits)}`;
      if (await isUsernameAvailable(candidate)) return candidate;
    }
    throw new AccountError('USERNAME_GENERATION_FAILED', 'Kullanıcı adı üretilemedi', 500);
  }

  // `legacyUsername`: eski formlar (grup kurma, katılma isteği) serbest metin kullanıcı adı gönderir.
  async function createAccount({
    _id,
    username,
    password,
    passwordHash,
    name,
    profileImage,
    googleSub,
    email,
    usernamePending = false,
    legacyUsername = false
  }) {
    const usernameError = legacyUsername ? validateLegacyUsername(username) : validateNewUsername(username);
    if (usernameError) throw new AccountError('INVALID_USERNAME', usernameError);
    if (password !== undefined) {
      const passwordError = legacyUsername ? null : validateNewPassword(password);
      if (passwordError) throw new AccountError('INVALID_PASSWORD', passwordError);
    }

    const cleanUsername = username.trim();
    const document = {
      username: cleanUsername,
      usernameLower: usernameKey(cleanUsername),
      passwordHash: passwordHash || (password ? await hashPassword(password) : null),
      name: normalizeName(name) || cleanUsername,
      profileImage: profileImage || DEFAULT_PROFILE_IMAGE,
      usernamePending: Boolean(usernamePending),
      groups: [],
      createdAt: new Date()
    };
    if (_id) document._id = _id;
    if (googleSub) document.googleSub = String(googleSub);
    const normalizedEmail = normalizeEmail(email);
    if (normalizedEmail) document.email = normalizedEmail;

    try {
      const created = await Account.create(document);
      return created.toObject();
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        if (error.keyPattern?.email) throw new AccountError('EMAIL_TAKEN', 'Bu e-posta başka bir hesaba bağlı', 409);
        if (error.keyPattern?.googleSub) throw new AccountError('GOOGLE_TAKEN', 'Bu Google hesabı başka bir hesaba bağlı', 409);
        throw new AccountError('USERNAME_TAKEN', 'Bu kullanıcı adı alınmış', 409);
      }
      throw error;
    }
  }

  // users_<groupId> içindeki ad / profil resmi / kullanıcı adı kopyalarını hesapla aynı tutar
  // (sıralama ve üye listeleri bu kopyaları okur).
  async function syncMemberCopies(account, fields) {
    const update = {};
    if (fields.name !== undefined) update.name = fields.name;
    if (fields.profileImage !== undefined) update.profileImage = fields.profileImage;
    if (fields.username !== undefined) update.username = fields.username;
    if (!Object.keys(update).length) return [];
    const results = await Promise.allSettled((account.groups || []).map(({ groupId }) =>
      getGroupCollections(groupId).users.updateOne({ _id: account._id }, { $set: update })
    ));
    return results.filter(result => result.status === 'rejected').map(result => result.reason);
  }

  async function updateAccountProfile(accountId, { name, profileImage, username, legacyUsername = false } = {}) {
    const account = await findAccountById(accountId);
    if (!account) throw new AccountError('ACCOUNT_NOT_FOUND', 'Hesap bulunamadı', 404);

    const update = {};
    if (name !== undefined) {
      const cleanName = normalizeName(name);
      if (!cleanName) throw new AccountError('INVALID_NAME', 'Ad boş olamaz');
      update.name = cleanName;
    }
    if (profileImage !== undefined) update.profileImage = profileImage || DEFAULT_PROFILE_IMAGE;
    if (username !== undefined && usernameKey(username) !== account.usernameLower) {
      const usernameError = legacyUsername ? validateLegacyUsername(username) : validateNewUsername(username);
      if (usernameError) throw new AccountError('INVALID_USERNAME', usernameError);
      const nextChangeAt = legacyUsername ? null : usernameNextChangeAt(account);
      if (nextChangeAt) {
        const when = nextChangeAt.toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });
        throw new AccountError('USERNAME_COOLDOWN', `Kullanıcı adınızı 3 günde bir değiştirebilirsiniz. ${when} tarihinden sonra tekrar deneyebilirsiniz.`, 429);
      }
      update.username = username.trim();
      update.usernameLower = usernameKey(username);
      update.usernameChangedAt = new Date();
    } else if (username !== undefined && username.trim() !== account.username) {
      // Yalnız büyük/küçük harf değişti.
      update.username = username.trim();
    }
    if (username !== undefined) update.usernamePending = false;
    if (!Object.keys(update).length) return { account, previous: account };

    let updated;
    try {
      updated = await Account.findByIdAndUpdate(account._id, { $set: update }, { returnDocument: 'after' }).lean();
    } catch (error) {
      if (isDuplicateKeyError(error)) throw new AccountError('USERNAME_TAKEN', 'Bu kullanıcı adı alınmış', 409);
      throw error;
    }
    const syncErrors = await syncMemberCopies(updated, update);
    syncErrors.forEach(error => console.error('Üyelik kopyası güncellenemedi:', error));
    return { account: updated, previous: account };
  }

  async function setAccountPassword(accountId, password, { legacy = false } = {}) {
    const passwordError = legacy ? null : validateNewPassword(password);
    if (passwordError) throw new AccountError('INVALID_PASSWORD', passwordError);
    const passwordHash = await hashPassword(password);
    const updated = await Account.findByIdAndUpdate(accountId, { $set: { passwordHash } }, { returnDocument: 'after' }).lean();
    if (!updated) throw new AccountError('ACCOUNT_NOT_FOUND', 'Hesap bulunamadı', 404);
    return updated;
  }

  async function recordAccountLogin(accountId) {
    await Account.updateOne({ _id: accountId }, { $set: { lastLoginAt: new Date() } });
  }

  // Şifre değişince (ya da hesap silinince) hesabın diğer cihazlardaki oturumları kapanır.
  async function invalidateAccountSessions(accountId, exceptSessionId = null) {
    const filter = { 'session.accountId': String(accountId) };
    if (exceptSessionId) filter._id = { $ne: exceptSessionId };
    await mongoose.connection.db.collection('sessions').deleteMany(filter);
  }

  return {
    accountService: {
      createAccount,
      findAccountById,
      findAccountByLogin,
      generateUniqueUsername,
      hashPassword,
      invalidateAccountSessions,
      isUsernameAvailable,
      recordAccountLogin,
      setAccountPassword,
      syncMemberCopies,
      updateAccountProfile,
      verifyPassword
    }
  };
}

module.exports = {
  AccountError,
  DEFAULT_PROFILE_IMAGE,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  USERNAME_CHANGE_COOLDOWN_MS,
  createAccountService,
  normalizeEmail,
  normalizeName,
  publicAccount,
  usernameNextChangeAt,
  validateNewPassword
};
