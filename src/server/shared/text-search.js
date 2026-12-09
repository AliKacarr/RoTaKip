'use strict';

// Bellekte yapılan aramaların (Makaleler, Videolar) ortak Türkçe metin yardımcıları. Mongo regex'i Türkçe
// harfleri (ı/İ, â) doğru eşleyemediğinden metinler "katlanmış" biçimde karşılaştırılır.

const SEARCH_MIN_LENGTH = 2;

// Soru kalıplarındaki sözcükler ("Kader nedir?", "Allah neden ...") sonucu daraltmasın diye
// sorguda başka sözcük varsa yok sayılır. Değerler katlanmış (küçük harf, Türkçe karaktersiz) yazılır.
const SEARCH_STOPWORDS = new Set([
  'acaba', 'bir', 'bu', 'da', 'de', 'gibi', 'hakkinda', 'icin', 'ile', 'ki', 'mi', 'midir', 'mu', 'mudur',
  'nasil', 'ne', 'neden', 'nedir', 'nicin', 'niye', 'o', 'olan', 'olur', 'su', 've', 'var', 'veya', 'ya'
]);
const APOSTROPHES = new Set(["'", '’', '‘', '`', '´']);

// Tek karakteri aramaya uygun biçime getirir: Türkçe küçük harf, aksan/çengel yok ("Kâinat" → "kainat",
// "İslam'da" → "islamda"). Kesme işareti silinir, harf/rakam dışı her şey boşluk olur.
function foldChar(character) {
  if (APOSTROPHES.has(character)) return '';
  const folded = character
    .toLocaleLowerCase('tr')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ı/g, 'i');
  return /^[\p{L}\p{N}]+$/u.test(folded) ? folded : ' ';
}

// Katlanmış metinle birlikte, katlanmış her karakterin özgün metindeki [başlangıç, bitiş) aralığını döner;
// vurgu aralıkları bu sayede özgün başlık/metin üzerinde işaretlenebilir. Ardışık boşluklar teke iner.
function foldWithMap(value) {
  const source = String(value || '');
  let folded = '';
  const map = [];
  let offset = 0;
  for (const character of source) {
    const end = offset + character.length;
    for (const piece of foldChar(character)) {
      if (piece === ' ' && (folded === '' || folded.endsWith(' '))) continue;
      folded += piece;
      map.push([offset, end]);
    }
    offset = end;
  }
  if (folded.endsWith(' ')) {
    folded = folded.slice(0, -1);
    map.pop();
  }
  return { folded, map };
}

function foldText(value) {
  return foldWithMap(value).folded;
}

// Sorgunun anlamlı sözcükleri (katlanmış, tekrarsız); yalnız soru sözcüklerinden oluşuyorsa hepsi.
function searchTokens(query, minLength = SEARCH_MIN_LENGTH) {
  const words = [...new Set(foldText(query).split(' ').filter(word => word.length >= minLength))];
  const meaningful = words.filter(word => !SEARCH_STOPWORDS.has(word));
  return meaningful.length ? meaningful : words;
}

function findOccurrences(haystack, needle, wordStartOnly) {
  const hits = [];
  let index = haystack.indexOf(needle);
  while (index !== -1 && hits.length < 20) {
    const atWordStart = index === 0 || haystack[index - 1] === ' ';
    if (!wordStartOnly || atWordStart) hits.push({ index, atWordStart });
    index = haystack.indexOf(needle, index + 1);
  }
  return hits;
}

// Bir sözcüğün alanda nasıl geçtiğini bulur. Tam geçiş tam puan alır; Türkçe çekim ekleri nedeniyle
// ("kötülüğe" / "kötülük") uzun sözcüklerin son iki harfi atılmış kökü sözcük başında aranır (yarım puan).
// Kısa sözcükler ("ruh", "can") yalnız sözcük başında eşleşir ki "kader" içinde "ad" bulunmasın.
function matchToken(haystack, token) {
  const exact = findOccurrences(haystack, token, token.length <= 3);
  if (exact.length) {
    return { needle: token, hits: exact, factor: exact.some(hit => hit.atWordStart) ? 1.5 : 1 };
  }
  if (token.length >= 5) {
    const stem = token.slice(0, Math.max(4, token.length - 2));
    const partial = findOccurrences(haystack, stem, true);
    if (partial.length) return { needle: stem, hits: partial, factor: 0.6 };
  }
  return null;
}

function mergeRanges(ranges) {
  const sorted = ranges.slice().sort((left, right) => left[0] - right[0]);
  const merged = [];
  for (const range of sorted) {
    const last = merged.at(-1);
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push(range.slice());
  }
  return merged;
}

// İstemcinin vurgulayacağı aralıklar özgün metin üzerinden hesaplanır.
function highlightRanges(value, tokens) {
  const { folded, map } = foldWithMap(value);
  const ranges = [];
  for (const token of tokens) {
    const match = matchToken(folded, token);
    if (!match) continue;
    for (const hit of match.hits) {
      ranges.push([map[hit.index][0], map[hit.index + match.needle.length - 1][1]]);
    }
  }
  return mergeRanges(ranges);
}

module.exports = {
  SEARCH_MIN_LENGTH,
  SEARCH_STOPWORDS,
  findOccurrences,
  foldChar,
  foldText,
  foldWithMap,
  highlightRanges,
  matchToken,
  mergeRanges,
  searchTokens
};
