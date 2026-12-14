'use strict';

// Kullanıcı adı kuralları. Kullanıcı adı site genelinde tekildir ve büyük/küçük harf duyarsız
// karşılaştırılır (`usernameKey`). Yeni hesaplarda yalnız a-z, 0-9, nokta ve alt çizgi kabul edilir;
// "@" hiçbir zaman kabul edilmez, böylece bir e-posta adresi başkasının kullanıcı adı olamaz
// (girişte "@" içeren değer e-posta olarak aranır).

const USERNAME_MIN_LENGTH = 3;
const USERNAME_MAX_LENGTH = 30;
// Eski (grup başına) kullanıcı adları serbest metindi; göç edenler ve geçiş dönemindeki eski
// formlar için bu uzunluk ve "@" yasağı yeterlidir.
const LEGACY_USERNAME_MAX_LENGTH = 40;
const USERNAME_PATTERN = /^[a-z0-9._]+$/;
const RESERVED_USERNAMES = new Set([
  'admin', 'administrator', 'yonetici', 'rotakip', 'destek', 'support', 'root', 'system',
  'sistem', 'api', 'www', 'sayfam', 'gruplar', 'grup', 'kitaplik', 'tefekkur', 'tesbihat', 'videolar'
]);

// Karşılaştırma anahtarı: kırpılmış, küçük harf. "İ".toLowerCase() "i̇" (i + U+0307) verdiği için
// birleşen nokta atılır; "İsmail" ile "ismail" aynı anahtara düşer.
function usernameKey(value) {
  if (typeof value !== 'string') return '';
  return value.trim().normalize('NFC').toLowerCase().replace(/̇/g, '');
}

// Yeni hesap / kullanıcı adı değişikliği: hata varsa Türkçe mesaj döner, yoksa null.
function validateNewUsername(value) {
  if (typeof value !== 'string') return 'Kullanıcı adı gerekli';
  const username = value.trim();
  if (username.length < USERNAME_MIN_LENGTH || username.length > USERNAME_MAX_LENGTH) {
    return `Kullanıcı adı ${USERNAME_MIN_LENGTH}-${USERNAME_MAX_LENGTH} karakter olmalıdır`;
  }
  if (username.includes('@')) return 'Kullanıcı adında @ kullanılamaz';
  if (!USERNAME_PATTERN.test(username)) {
    return 'Kullanıcı adında yalnız küçük harf (a-z), rakam, nokta ve alt çizgi kullanılabilir';
  }
  if (/^[._]|[._]$/.test(username) || /[._]{2}/.test(username)) {
    return 'Kullanıcı adı nokta ya da alt çizgiyle başlayıp bitemez, bunlar art arda gelemez';
  }
  if (RESERVED_USERNAMES.has(username)) return 'Bu kullanıcı adı kullanılamaz';
  return null;
}

// Geçiş dönemindeki eski formlar (grup kurma, katılma isteği, davet kodu) serbest metin gönderir.
function validateLegacyUsername(value) {
  if (typeof value !== 'string' || !value.trim()) return 'Kullanıcı adı gerekli';
  const username = value.trim();
  if (username.length > LEGACY_USERNAME_MAX_LENGTH) {
    return `Kullanıcı adı en fazla ${LEGACY_USERNAME_MAX_LENGTH} karakter olabilir`;
  }
  if (username.includes('@')) return 'Kullanıcı adında @ kullanılamaz';
  if (RESERVED_USERNAMES.has(usernameKey(username))) return 'Bu kullanıcı adı kullanılamaz';
  return null;
}

// Google e-postasından ya da addan kurallara uyan bir kullanıcı adı tabanı türetir.
const TURKISH_ASCII = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };

function suggestUsernameBase(source) {
  const raw = usernameKey(String(source || '').split('@')[0])
    .replace(/[çğıöşüâîû]/g, letter => TURKISH_ASCII[letter] || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9._]+/g, '.')
    .replace(/[._]{2,}/g, '.')
    .replace(/^[._]+|[._]+$/g, '');
  let base = raw.slice(0, USERNAME_MAX_LENGTH - 4).replace(/[._]+$/g, '');
  if (base.length < USERNAME_MIN_LENGTH || RESERVED_USERNAMES.has(base)) base = `okur${base}`.slice(0, USERNAME_MAX_LENGTH - 4);
  return base;
}

module.exports = {
  LEGACY_USERNAME_MAX_LENGTH,
  RESERVED_USERNAMES,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  suggestUsernameBase,
  usernameKey,
  validateLegacyUsername,
  validateNewUsername
};
