'use strict';

const VALID_AMOUNT_TYPES = new Set(['sayfa', 'dakika']);

const VALID_CETELE_FIELD_TYPES = new Set(['sayi', 'metin']);

// Grup kapağı (okumalar-hero) arka planı:
// - "gorsel": yöneticinin cihazından yüklediği grup resmi (varsayılan; resim yoksa istemcide İndigo görünür),
// - "yuklenen": yöneticinin yalnız kapak için yüklediği resim (UserGroup.heroImage, Dropbox),
// - renk anahtarları: sabit renk geçişleri (istemcide group-bootstrap.js HERO_COLORS ile aynı sıra/anahtar),
// - "renk:#rrggbb": yöneticinin Renk Seç ile belirlediği özel renk,
// - "resim:<grup>-<n>": Tefekkür paylaşımındaki hazır fotoğraflar (public/images/share-backgrounds/<grup>-<n>.webp).
const DEFAULT_HERO_THEME = 'gorsel';
const HERO_UPLOADED_THEME = 'yuklenen';
const HERO_COLOR_THEMES = Object.freeze([
  'indigo', 'lavanta', 'mor', 'gece-mavisi', 'okyanus', 'gok', 'turkuaz', 'zumrut',
  'orman', 'zeytin', 'kehribar', 'gunbatimi', 'mercan', 'gul', 'bordo', 'toprak',
  'kahve', 'gece', 'grafit', 'siyah'
]);
const VALID_HERO_THEMES = new Set([DEFAULT_HERO_THEME, HERO_UPLOADED_THEME, ...HERO_COLOR_THEMES]);
const HERO_CUSTOM_COLOR_PATTERN = /^renk:#[0-9a-f]{6}$/;
const HERO_PICTURE_PATTERN = /^resim:([a-z]{2,12}-\d{1,2})$/;

// Hazır fotoğrafın dosya anahtarı ("resim:deniz-3" → "deniz-3"); değilse null.
function heroPictureKey(value) {
  const match = typeof value === 'string' ? HERO_PICTURE_PATTERN.exec(value) : null;
  return match ? match[1] : null;
}

function isValidHeroTheme(value) {
  return VALID_HERO_THEMES.has(value) || heroPictureKey(value) !== null || (typeof value === 'string' && HERO_CUSTOM_COLOR_PATTERN.test(value));
}

function normalizeHeroTheme(value) {
  return isValidHeroTheme(value) ? value : DEFAULT_HERO_THEME;
}

function normalizeAmountType(value) {
  return VALID_AMOUNT_TYPES.has(value) ? value : 'sayfa';
}

module.exports = {
  DEFAULT_HERO_THEME,
  HERO_COLOR_THEMES,
  HERO_UPLOADED_THEME,
  VALID_HERO_THEMES,
  heroPictureKey,
  isValidHeroTheme,
  normalizeHeroTheme,
  VALID_AMOUNT_TYPES,
  VALID_CETELE_FIELD_TYPES,
  normalizeAmountType
};
