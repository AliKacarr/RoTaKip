'use strict';

// Makale tam metninin hazırlanması (scripts/import-article-contents.js) ve sunulması (article.service.js)
// için ortak, çerçevesiz yardımcılar. Kaynak sitedeki (WordPress) içerik yalnız <p> ve <br> kullanır;
// HTML hiç saklanmaz: metin, düz paragraf dizisine çevrilir (`<br>` → paragraf içinde "\n").
// İstemci paragrafları `textContent` ile çizer, böylece kaynak içerikten sayfaya HTML/betik sızamaz.

const WORDS_PER_MINUTE = 200;
const MAX_PARAGRAPHS = 400;
const MAX_PARAGRAPH_LENGTH = 6000;
const SLUG_MAX_LENGTH = 120;

const NAMED_ENTITIES = Object.freeze({
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  laquo: '«',
  raquo: '»'
});

function decodeHtmlEntities(value) {
  return String(value || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body) => {
    if (body[0] === '#') {
      const hex = body[1] === 'x' || body[1] === 'X';
      const code = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (!Number.isInteger(code) || code <= 0 || code > 0x10ffff) return '';
      // Kontrol karakterleri metne alınmaz; NBSP düz boşluk olur.
      if (code < 32 || (code >= 0x7f && code < 0xa0)) return '';
      return code === 0xa0 ? ' ' : String.fromCodePoint(code);
    }
    const named = NAMED_ENTITIES[body.toLowerCase()];
    return named === undefined ? match : named;
  });
}

const LINE_BREAK = '\u0001';
const PARAGRAPH_BREAK = '\u0002';

// WordPress `content.rendered` HTML'ini paragraf dizisine çevirir. Kaynak koddaki satır sonları
// boşluk sayılır; `<br>` paragraf içinde satır sonu, `<p>`/`</p>` ve blok etiketleri paragraf sınırıdır.
// Diğer etiketler (ör. <strong>) atılır, içindeki metin korunur; boş paragraflar düşer.
function htmlToParagraphs(html) {
  const marked = String(html || '')
    .replace(/<(script|style|iframe|noscript)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/<br\s*\/?>/gi, LINE_BREAK)
    .replace(/<\/?(?:p|div|h[1-6]|blockquote|li|ul|ol|figure|section)\b[^>]*>/gi, PARAGRAPH_BREAK)
    .replace(/<[^>]*>/g, '');

  return marked
    .split(PARAGRAPH_BREAK)
    .map(block => decodeHtmlEntities(block)
      .split(LINE_BREAK)
      .map(line => line.replace(/[ \t\u00a0]+/g, ' ').trim())
      .filter(Boolean)
      .join('\n'))
    .filter(Boolean)
    .slice(0, MAX_PARAGRAPHS)
    .map(paragraph => paragraph.slice(0, MAX_PARAGRAPH_LENGTH));
}

// Veritabanından gelen içeriğe yine de güvenilmez: yalnız boş olmayan metin paragrafları döner.
function normalizeParagraphs(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter(paragraph => typeof paragraph === 'string')
    .map(paragraph => paragraph.trim().slice(0, MAX_PARAGRAPH_LENGTH))
    .filter(Boolean)
    .slice(0, MAX_PARAGRAPHS);
}

function countWords(paragraphs) {
  return paragraphs.reduce((total, paragraph) => total + paragraph.split(/\s+/).filter(Boolean).length, 0);
}

function estimateReadingMinutes(paragraphs) {
  const words = countWords(paragraphs);
  return words ? Math.max(1, Math.round(words / WORDS_PER_MINUTE)) : 0;
}

// https://site/inkar-mumkun-mu-2/ → "inkar-mumkun-mu-2" (kaynak sitedeki kısa ad).
function sourceSlugFromUrl(url) {
  try {
    const segments = new URL(String(url)).pathname.split('/').filter(Boolean);
    const slug = decodeURIComponent(segments.at(-1) || '').toLowerCase();
    return /^[a-z0-9-]+$/.test(slug) ? slug : '';
  } catch (_error) {
    return '';
  }
}

// Bizim adreslerde kullanılan kısa ad: WordPress'in kopya yazılara eklediği "-2", "-3" eki atılır.
function baseArticleSlug(sourceSlug) {
  return String(sourceSlug || '')
    .replace(/-\d+$/, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, SLUG_MAX_LENGTH)
    .replace(/-$/, '');
}

function isArticleSlug(value) {
  return typeof value === 'string'
    && value.length <= SLUG_MAX_LENGTH
    && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

function isObjectIdHex(value) {
  return typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value);
}

// WordPress görsel adresinin başka boyuttaki kopyası: ...-1024x1024.png → ...-600x600.png
function imageSizeVariant(url, size) {
  const value = String(url || '');
  if (!/-\d+x\d+\.(?:png|jpe?g|webp)$/i.test(value)) return '';
  return value.replace(/-\d+x\d+(\.\w+)$/, `-${size}x${size}$1`);
}

module.exports = {
  MAX_PARAGRAPHS,
  MAX_PARAGRAPH_LENGTH,
  SLUG_MAX_LENGTH,
  WORDS_PER_MINUTE,
  baseArticleSlug,
  countWords,
  decodeHtmlEntities,
  estimateReadingMinutes,
  htmlToParagraphs,
  imageSizeVariant,
  isArticleSlug,
  isObjectIdHex,
  normalizeParagraphs,
  sourceSlugFromUrl
};
