'use strict';

const crypto = require('crypto');

// Üyeye özel davet kodu: 8 karakter, karıştırılabilen harf/rakamlar (I, O, 0, 1) yok.
// Kod veritabanında yalnız SHA-256 özetiyle tutulur.
const INVITE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const INVITE_CODE_LENGTH = 8;
const INVITE_CODE_PATTERN = new RegExp(`^[${INVITE_CODE_ALPHABET}]{${INVITE_CODE_LENGTH}}$`);
// Kod sistemine geçmeden önce paylaşılmış davet bağlantılarının belirteci (süreleri dolana kadar geçerli).
const LEGACY_INVITE_TOKEN_PATTERN = /^[a-f0-9]{32}$/;

function generateInviteCode() {
  let code = '';
  for (let index = 0; index < INVITE_CODE_LENGTH; index += 1) {
    code += INVITE_CODE_ALPHABET[crypto.randomInt(INVITE_CODE_ALPHABET.length)];
  }
  return code;
}

// Kullanıcının yazdığı kodu tek biçime getirir: boşluk/tire atılır, büyük harfe çevrilir.
// Geçersiz biçimde null döner; eski bağlantı belirteçleri olduğu gibi kabul edilir.
function normalizeInviteCode(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (LEGACY_INVITE_TOKEN_PATTERN.test(trimmed)) return trimmed;
  const code = trimmed.replace(/[\s-]+/g, '').toLocaleUpperCase('en-US');
  return INVITE_CODE_PATTERN.test(code) ? code : null;
}

function hashInviteCode(code) {
  return crypto.createHash('sha256').update(code).digest('hex');
}

module.exports = {
  INVITE_CODE_LENGTH,
  generateInviteCode,
  hashInviteCode,
  normalizeInviteCode
};
