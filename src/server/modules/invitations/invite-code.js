'use strict';

const crypto = require('crypto');

// Grup davet linkinin kodu (/katil/<kod>): 8 karakter, karıştırılabilen harf/rakamlar (I, O, 0, 1) yok.
const INVITE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const INVITE_CODE_LENGTH = 8;
const INVITE_CODE_PATTERN = new RegExp(`^[${INVITE_CODE_ALPHABET}]{${INVITE_CODE_LENGTH}}$`);

function generateInviteCode() {
  let code = '';
  for (let index = 0; index < INVITE_CODE_LENGTH; index += 1) {
    code += INVITE_CODE_ALPHABET[crypto.randomInt(INVITE_CODE_ALPHABET.length)];
  }
  return code;
}

// Kullanıcının yazdığı kodu (ya da yapıştırdığı /katil/<kod> linkini) tek biçime getirir:
// boşluk/tire atılır, büyük harfe çevrilir. Geçersiz biçimde null döner.
function normalizeInviteCode(value) {
  if (typeof value !== 'string') return null;
  const linkMatch = value.match(/\/katil\/([^/?#\s]+)/i);
  const raw = linkMatch ? linkMatch[1] : value;
  const code = raw.trim().replace(/[\s-]+/g, '').toLocaleUpperCase('en-US');
  return INVITE_CODE_PATTERN.test(code) ? code : null;
}

module.exports = {
  INVITE_CODE_LENGTH,
  generateInviteCode,
  normalizeInviteCode
};
