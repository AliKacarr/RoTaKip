'use strict';

// Risale fihristini sayfalardaki başlık bloklarından (`t: 'h'`) kademeli olarak kurar.
// Ana başlıklar (level 1) olduğu gibi kalır; her ana başlığın altı sayfa başlıklarından yeniden dizilir.
// Başlık bloklarında seviye yoktur: seviyeyi "kapsayıcı" kelimeler belirler (Makam, Mevkıf, Kısım, Şule
// > Mebhas, Maksat). Açık bir kapsayıcının altındaki Nokta, Nükte, Esas… bir kademe içeride durur;
// sıra sayısı taşımayan başlık (Mukaddime, Hâtime, Zeyl, risale adı) kapsayıcıları kapatır.
// Fihristte elle sadeleştirilmiş başlık aynı yerdeki sayfa başlığıyla eşleşirse kendi adını korur;
// "1–3. Nokta" gibi aralık kayıtları kalkar, yerine tek tek başlıklar gelir.
// Sayfada düz yazı olarak geçen başlıklar ve ana başlık düzeltmeleri scripts/data/risale-toc-edits.json'dadır.

const MAX_LEVEL = 4;
// Elle yazılmış kayıt, en çok bu kadar sonraki sayfadaki başlıkla eşleşir.
const MATCH_PAGES = 2;
const CONTAINERS = [
  ['MEVKIF', 1], ['KISIM', 1], ['BAB', 1], ['ŞULE', 1], ['MAKAM', 1],
  ['MEBHAS', 2], ['MAKSAT', 2]
];
const ORDINAL = /(?:^|[\s'’])\S*(?:İNCİ|INCI|UNCU|ÜNCÜ)(?:Sİ|SI|SU|SÜ)?(?=$|[\s:,'’])/;
const RANGE_TITLE = /^\d+\s*[–—-]\s*\d+\.\s/;
const LISTING_ROOT = /^(?:Fihrist|İçindekiler)$/;
const LOWER_WORDS = new Set(['ve', 'ile', 'ki', '(asm)', '(ra)', '(rh)']);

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
  // "(ÂYETÜ'L-KÜBRA)" gibi parantezle başlayan kelimede de ilk harf büyür.
  return value.toLocaleLowerCase('tr').split(' ').map((word, index) => (index && LOWER_WORDS.has(word)
    ? word : word.replace(/^[^\p{L}\p{N}]*\p{L}/u, letter => letter.toLocaleUpperCase('tr')))).join(' ');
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
    // Elle eklenen başlık (Mukaddime, Hâtime, mektup adı) kapsayıcıları açıp kapatmaz.
    if (head.added) return Math.min(2 + open.length, MAX_LEVEL);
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

// Ana başlık düzeltmeleri: `remove` [sayfa, ad] kayıtlarını çıkarır, `roots` [sayfa, blok|null, ad] ekler.
function applyTocEdits(toc, { remove = [], roots = [] } = {}) {
  let result = toc;
  for (const [page, title] of remove) {
    const rest = result.filter(entry => entry.page !== page || entry.title !== title);
    if (rest.length !== result.length - 1) throw new Error(`Fihristten çıkarılacak kayıt bulunamadı: ${title} (s. ${page})`);
    result = rest;
  }
  const added = roots.map(([page, block, title]) => ({ level: 1, title, page, ...(block === null ? {} : { block }) }));
  return [...result, ...added].sort((a, b) => a.page - b.page || (a.block || 0) - (b.block || 0) || a.level - b.level);
}

// Elle eklenen `headings` [sayfa, blok, ad] ile sayfa başlıkları tek sırada birleşir.
// `skip` başka başlığın parçası olan satırları ("BİRİNCİ KISIM" + "İLK HAYATI") listeden çıkarır.
function mergeHeadings(heads, { headings = [], titles = {}, skip = [] } = {}) {
  const known = new Set(heads.map(head => head.page + '/' + head.block));
  return [
    ...heads.filter(head => !skip.includes(head.page + '/' + head.block))
      .map(head => ({ ...head, title: titles[head.page + '/' + head.block] })),
    ...headings.filter(([page, block]) => !known.has(page + '/' + block))
      .map(([page, block, title]) => ({ page, block, text: title, title, added: true }))
  ].sort((a, b) => a.page - b.page || a.block - b.block);
}

/**
 * @param {Array<{level:number,title:string,page:number,block?:number}>} base mevcut fihrist
 * @param {Array<{page:number,block:number,text:string}>} pageHeads sayfa sırasıyla başlık blokları
 * @param {object} [edits] kitabın risale-toc-edits.json kaydı
 * @returns {Array} yeni fihrist; ana başlık yoksa mevcut fihrist
 */
function buildRisaleToc(base, pageHeads, edits = {}) {
  const toc = applyTocEdits(base, edits);
  const heads = mergeHeadings(pageHeads, edits);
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
    // Kitabın kendi fihristindeki satırlar birbirinin altına girmez.
    const levels = LISTING_ROOT.test(root.title) ? sectionHeads.map(() => 2) : headingLevels(sectionHeads);
    const children = sectionHeads.map((head, i) => {
      const text = head.added ? head.text : withoutRoot(head.text, root.title);
      return {
        level: levels[i], title: head.title || displayTitle(text), page: head.page, block: head.block,
        heading: text, added: head.added, fixed: Boolean(head.title)
      };
    });
    for (const entry of curated) {
      if (RANGE_TITLE.test(entry.title)) continue;
      const from = position(entry);
      const near = child => !child.curated && !before(position(child), from) && child.page - entry.page <= MATCH_PAGES;
      const match = children.find(child => !child.added && near(child)
        && (child.page === entry.page || sharesStem(entry.title, child.heading)))
        || children.find(child => child.added && !child.curated && child.page === entry.page && sharesStem(entry.title, child.heading));
      if (!match) children.push({ ...entry, level: 2, curated: true });
      else {
        match.curated = true;
        if (!match.fixed && !isSimpleHeading(match.heading)) match.title = entry.title;
      }
    }
    children.sort((a, b) => a.page - b.page || (a.block ?? -1) - (b.block ?? -1));
    result.push(root, ...children.map(({ level, title, page, block }) => ({
      level, title, page, ...(block === undefined ? {} : { block })
    })));
  });
  return result;
}

/**
 * Hazır fihrist dosyasının satırlarını kayda çevirir; metinde olmayan yer, bozuk sıra ya da atlanan
 * kademe varsa durur (kitap metni değişmişse yanlış yere giden fihrist yazılmasın).
 * @param {Array<[number, string, number, number?]>} rows [kademe, ad, sayfa, blok?]
 * @param {Array<{index:number, blocks?:Array}>} pages kitabın sayfaları
 */
function readTocRows(rows, pages) {
  const blockCounts = new Map(pages.map(page => [page.index, page.blocks?.length || 0]));
  let previous = { level: 0, page: 0 };
  return rows.map(([level, title, page, block]) => {
    const entry = { level, title, page, ...(block === undefined ? {} : { block }) };
    const where = `${title} (s. ${page})`;
    if (!blockCounts.has(page) || (block || 0) >= blockCounts.get(page)) throw new Error(`Fihrist kaydının yeri metinde yok: ${where}`);
    if (before(position(entry), position(previous))) throw new Error(`Fihrist sırası bozuk: ${where}`);
    if (level < 1 || level > previous.level + 1) throw new Error(`Fihristte kademe atlanmış: ${where}`);
    previous = entry;
    return entry;
  });
}

module.exports = { buildRisaleToc, displayTitle, headingLevels, readTocRows };
