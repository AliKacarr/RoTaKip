'use strict';

// Risale fihristini sayfalardaki başlık bloklarından (`t: 'h'`) kademeli olarak kurar.
// Ana başlıklar (level 1) olduğu gibi kalır; her ana başlığın altı sayfa başlıklarından yeniden dizilir.
// Başlık bloklarında seviye yoktur: seviyeyi "kapsayıcı" kelimeler belirler (Makam, Mevkıf, Kısım, Şule
// > Mebhas, Maksat). Açık bir kapsayıcının altındaki Nokta, Nükte, Esas… bir kademe içeride durur;
// sıra sayısı taşımayan başlık (Mukaddime, Hâtime, Zeyl, risale adı) kapsayıcıları kapatır.
// Fihristte elle sadeleştirilmiş başlık aynı yerdeki sayfa başlığıyla eşleşirse kendi adını korur;
// "1–3. Nokta" gibi aralık kayıtları kalkar, yerine tek tek başlıklar gelir.

const MAX_LEVEL = 4;
// Elle yazılmış kayıt, en çok bu kadar sonraki sayfadaki başlıkla eşleşir.
const MATCH_PAGES = 2;
const CONTAINERS = [
  ['MEVKIF', 1], ['KISIM', 1], ['BAB', 1], ['ŞULE', 1], ['MAKAM', 1],
  ['MEBHAS', 2], ['MAKSAT', 2]
];
const ORDINAL = /(?:^|[\s'’])\S*(?:İNCİ|INCI|UNCU|ÜNCÜ)(?:Sİ|SI|SU|SÜ)?(?=$|[\s:,'’])/;
const RANGE_TITLE = /^\d+\s*[–—-]\s*\d+\.\s/;
const LOWER_WORDS = new Set(['ve', 'ile', 'ki']);

const upper = text => String(text).toLocaleUpperCase('tr');

function containerRank(text) {
  const words = upper(text).replace(/[:.,]+$/, '').trim().split(/\s+/);
  const word = words.at(-1).split(/['’]/)[0];
  return CONTAINERS.find(([key]) => word.startsWith(key))?.[1] || 0;
}

// "BİRİNCİ NOKTA" → "Birinci Nokta"; karışık yazılmış başlık olduğu gibi kalır.
function displayTitle(text) {
  const value = String(text).replace(/\s+/g, ' ').replace(/\s*:$/, '').trim();
  if (value !== upper(value)) return value;
  return value.toLocaleLowerCase('tr').split(' ').map((word, index) => (index && LOWER_WORDS.has(word)
    ? word : word.charAt(0).toLocaleUpperCase('tr') + word.slice(1))).join(' ');
}

// Sıra sayıları dışında ortak bir kelime kökü (ilk 4 harf): "Birinci Zeyl" ~ "…MÜHİM BİR ZEYLİ…".
function stems(text) {
  return String(text).toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-zçğıöşü]+/).filter(word => word.length >= 4 && !/(inci|ıncı|uncu|üncü)(si|sı|su|sü)?$/.test(word))
    .map(word => word.slice(0, 4));
}

function sharesStem(title, heading) {
  if (heading === undefined) return false;
  const known = new Set(stems(heading));
  return stems(title).some(stem => known.has(stem));
}

// "ON BİRİNCİ NÜKTE" gibi sıra sayısı + tek kelime; fihristte elle yazılmış ad bunun yerine geçmez.
function isSimpleHeading(text) {
  if (text === undefined) return false;
  const words = upper(text).replace(/[:.,]+$/, '').trim().split(/\s+/);
  return words.length >= 2 && words.length <= 4 && ORDINAL.test(words.at(-2));
}

// "YİRMİ İKİNCİ SÖZ'ÜN İKİNCİ MAKAMI" → "İKİNCİ MAKAMI": ana başlık zaten üstte yazar.
function withoutRoot(text, rootTitle) {
  const prefix = upper(rootTitle).trim();
  const value = String(text).trim();
  if (!upper(value).startsWith(prefix)) return value;
  const rest = value.slice(prefix.length).replace(/^['’]\S*\s+/, '');
  if (rest === value.slice(prefix.length) || !isSimpleHeading(rest)) return value;
  const key = CONTAINERS.map(([word]) => word).find(word => new RegExp(`\\s${word}(?:I|İ|U|Ü)$`).test(upper(rest)));
  return key ? rest.slice(0, -1) : rest;
}

function headingLevels(heads) {
  const open = [];
  return heads.map(head => {
    const rank = containerRank(head.text);
    if (rank) {
      while (open.length && open.at(-1) >= rank) open.pop();
      const level = Math.min(2 + open.length, MAX_LEVEL);
      open.push(rank);
      return level;
    }
    if (!ORDINAL.test(upper(head.text))) {
      open.length = 0;
      return 2;
    }
    return Math.min(2 + open.length, MAX_LEVEL);
  });
}

const position = entry => [entry.page, entry.block || 0];
const before = (a, b) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);

/**
 * @param {Array<{level:number,title:string,page:number,block?:number}>} toc mevcut fihrist
 * @param {Array<{page:number,block:number,text:string}>} heads sayfa sırasıyla başlık blokları
 * @returns {Array} yeni fihrist; ana başlık yoksa mevcut fihrist
 */
function buildRisaleToc(toc, heads) {
  const roots = toc.filter(entry => entry.level === 1);
  if (!roots.length) return toc;
  // Bir kaydın ana başlığı: kendisinden önce başlayan son ana başlık. Blok numarası olmayan kayıt
  // sayfanın tamamını gösterir; aynı sayfadaki ana başlığa bağlanır.
  const ownerOf = entry => roots.findLastIndex(root => root.page < entry.page || (root.page === entry.page
    && (entry.block === undefined || (root.block || 0) <= entry.block)));
  const isRoot = head => roots.some(root => root.page === head.page && (root.block || 0) === head.block);
  const result = toc.filter(entry => entry.level !== 1 && ownerOf(entry) < 0);
  roots.forEach((root, index) => {
    const sectionHeads = heads.filter(head => !isRoot(head) && ownerOf(head) === index
      && !(head.page === root.page && head.block <= (root.block || 0)));
    const curated = toc.filter(entry => entry.level !== 1 && ownerOf(entry) === index);
    if (!sectionHeads.length) {
      result.push(root, ...curated);
      return;
    }
    const levels = headingLevels(sectionHeads);
    const children = sectionHeads.map((head, i) => {
      const text = withoutRoot(head.text, root.title);
      return { level: levels[i], title: displayTitle(text), page: head.page, block: head.block, heading: text };
    });
    for (const entry of curated) {
      if (RANGE_TITLE.test(entry.title)) continue;
      const from = position(entry);
      const match = children.find(child => !child.curated && !before(position(child), from)
        && (child.page === entry.page || (child.page - entry.page <= MATCH_PAGES && sharesStem(entry.title, child.heading))));
      if (!match) children.push({ ...entry, level: 2, curated: true });
      else {
        match.curated = true;
        if (!isSimpleHeading(match.heading)) match.title = entry.title;
      }
    }
    children.sort((a, b) => a.page - b.page || (a.block ?? -1) - (b.block ?? -1));
    result.push(root, ...children.map(({ curated: _curated, heading: _heading, ...child }) => child));
  });
  return result;
}

module.exports = { buildRisaleToc, displayTitle, headingLevels };
