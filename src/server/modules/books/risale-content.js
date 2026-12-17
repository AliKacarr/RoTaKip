'use strict';

// Risale-i Nur kitaplarının ham kaynaklarını Kitaplık belgelerine çevirir. Saf fonksiyonlar: ağ ve
// veritabanı yok. Kaynakları `scripts/fetch-book-sources.js risale` indirir, `scripts/import-books.js`
// MongoDB'ye yazar.
//
// Kaynak: RNK Neşriyat baskısının sayfa sayfa metni (Hugging Face "risaleinur/risale-nur-audio",
// RNK'nın yazılı izniyle; ATIF şartıyla, yalnızca TİCARİ OLMAYAN kullanım) ve aynı veri kümesindeki ses
// kliplerinin künyesi (RNK'nın bölüm/alt bölüm adları ve sayfa aralıkları → içindekiler).
//
// Sayfa metni seslendirme için düzlenmiştir: satır/paragraf sonları yoktur. Geri kazanılabilenler:
//   - " , " (virgülden önce boşluk) Türkçe kelimeden sonra gelince kaynaktaki bir ayraçtır (bölüm ya da
//     mektup sonu): paragraf sonu sayılır. Arapçadan sonra gelince Türkçe ekin bitiştiği yerdir
//     ("…بِنَفْسِهٖ , dir"): virgül atılır.
//   - İki ya da daha çok BÜYÜK HARFLİ kelime ("İKİNCİ MEBHAS", "KADER RİSALESİ") başlıktır.
//   - Uzun Arapça alıntılar (en az LONG_ARABIC_WORDS kelime) ayrı blok olur; kısa Arapça ifadeler cümlenin
//     içinde kalır (istemci yazı yönünü kendisi ayırır).
//
// Üretilen belgeler:
//   books:         { slug, title, kind: 'risale', unit: 'sayfa', firstPage, lastPage, toc, sources, … }
//                  toc: [{ level: 1|2, title, page, block? }] (`block`: başlık metinde bulunduysa sayfadaki blok sırası)
//   book_sections: { book, index (RNK sayfa no), blocks: [{ t: 'h' | 'p' | 'ar' | 'resim', text }] }
//                  ('resim': metinde olmayan bir fotoğrafın yeri; text = fotoğraf açıklaması)
// Bir bloğun kalıcı kimliği `<kitap>:<sayfa>:<blok sırası>`dır (kaldığı yer, lügat, notlar buna bağlanır).

const AUTHOR = 'Bediüzzaman Said Nursî';
const LONG_ARABIC_WORDS = 6;

// Veri kümesindeki kitap kimliği → Kitaplık künyesi (sıra: külliyatın alışılmış dizilişi).
const RISALE_BOOKS = [
  { uid: 'sozler', slug: 'sozler', title: 'Sözler' },
  { uid: 'mektubat', slug: 'mektubat', title: 'Mektubat' },
  { uid: 'lemalar', slug: 'lemalar', title: "Lem'alar" },
  { uid: 'sualar', slug: 'sualar', title: 'Şualar' },
  { uid: 'tarihce', slug: 'tarihce-i-hayat', title: 'Tarihçe-i Hayat' },
  { uid: 'mesnevi', slug: 'mesnevi-i-nuriye', title: 'Mesnevî-i Nuriye' },
  { uid: 'isarat', slug: 'isaratul-icaz', title: "İşaratü'l-İ'caz" },
  { uid: 'asamusa', slug: 'asa-yi-musa', title: 'Asâ-yı Mûsa' },
  { uid: 'sikke', slug: 'sikke-i-tasdik-i-gaybi', title: 'Sikke-i Tasdik-i Gaybî' },
  { uid: 'barla', slug: 'barla-lahikasi', title: 'Barla Lâhikası' },
  { uid: 'kastamonu', slug: 'kastamonu-lahikasi', title: 'Kastamonu Lâhikası' },
  { uid: 'emirdag1', slug: 'emirdag-lahikasi-1', title: 'Emirdağ Lâhikası 1' },
  { uid: 'emirdag2', slug: 'emirdag-lahikasi-2', title: 'Emirdağ Lâhikası 2' },
  { uid: 'muhakemat', slug: 'muhakemat', title: 'Muhakemat' },
  { uid: 'imankufur', slug: 'iman-ve-kufur-muvazeneleri', title: 'İman ve Küfür Muvazeneleri' }
];

// --- Başlıklar ------------------------------------------------------------------------------------

const UNITS = ['', 'Bir', 'İki', 'Üç', 'Dört', 'Beş', 'Altı', 'Yedi', 'Sekiz', 'Dokuz'];
const TENS = ['', 'On', 'Yirmi', 'Otuz', 'Kırk', 'Elli', 'Altmış', 'Yetmiş', 'Seksen', 'Doksan'];
const ORDINALS = {
  Bir: 'Birinci', İki: 'İkinci', Üç: 'Üçüncü', Dört: 'Dördüncü', Beş: 'Beşinci', Altı: 'Altıncı',
  Yedi: 'Yedinci', Sekiz: 'Sekizinci', Dokuz: 'Dokuzuncu', On: 'Onuncu', Yirmi: 'Yirminci',
  Otuz: 'Otuzuncu', Kırk: 'Kırkıncı', Elli: 'Ellinci', Altmış: 'Altmışıncı', Yetmiş: 'Yetmişinci',
  Seksen: 'Sekseninci', Doksan: 'Doksanıncı'
};

// 1–99 → "Birinci", "On Dördüncü", "Otuz Üçüncü".
function turkishOrdinal(number) {
  const n = Number(number);
  if (!Number.isInteger(n) || n < 1 || n > 99) return String(number);
  const words = [TENS[Math.floor(n / 10)], UNITS[n % 10]].filter(Boolean);
  words[words.length - 1] = ORDINALS[words[words.length - 1]];
  return words.join(' ');
}

// RNK klip başlıklarındaki kısaltmaları açar: "14.Lem'anın 2.Makamı" → "On Dördüncü Lem'anın İkinci Makamı",
// "1-6.Suret" → "1–6. Suret", "Bediüzzaman ve R.Nur" → "Bediüzzaman ve Risale-i Nur".
function expandSectionTitle(text) {
  return String(text || '')
    .replace(/\bR\.\s*Nur\b/g, 'Risale-i Nur')
    .replace(/(\d+)\s*-\s*(\d+)\.\s*(?=\S)/g, '$1–$2. ')
    // Sıra sayısından sonraki kelime büyük harfle başlar ("On Beşinci işaret" → "On Beşinci İşaret").
    .replace(/(^|[^\d–])(\d+)\.\s*(\p{Ll})/gu, (_match, before, n, letter) => `${before}${turkishOrdinal(n)} ${letter.toLocaleUpperCase('tr')}`)
    .replace(/(^|[^\d–])(\d+)\.(?=\s*\p{L})\s*/gu, (_match, before, n) => `${before}${turkishOrdinal(n)} `)
    .replace(/\s+/g, ' ')
    .trim();
}

// Klip alt bölüm etiketi: açıklama, yoksa sayı olmayan alt bölüm adı; okuma parçası ekleri
// ("1.Zeyl - 2", "İkinci Bab – 03") atılır.
function subsectionLabel(clip) {
  const raw = [clip.description, clip.subsection]
    .map(value => (value == null ? '' : String(value).trim()))
    .find(value => value && !/^\d+$/.test(value));
  return raw ? expandSectionTitle(raw.replace(/\s*[-–]\s*0*\d+$/, '')) : '';
}

/**
 * Bir kitabın kliplerinden içindekileri çıkarır: bölümler (seviye 1) ve alt bölümler (seviye 2).
 * Okuyucuların klip sınırları farklı olabildiğinden bölüm başlangıcı tüm okuyuculardaki en küçük sayfadır;
 * alt bölümler, o bölümde en çok adlandırılmış klibi olan okuyucudan alınır. Tek bölümlü kitaplarda
 * (Lâhikalar) içindekiler boştur.
 */
function buildRisaleToc(clips, { firstPage = 1, lastPage = Infinity } = {}) {
  const clamp = page => Math.min(Math.max(Number(page) || firstPage, firstPage), lastPage);
  const sections = new Map();
  for (const clip of clips) {
    const key = `${clip.section_no}|${clip.section}`;
    if (!sections.has(key)) sections.set(key, { no: Number(clip.section_no), title: clip.section, page: Infinity, clips: [] });
    const section = sections.get(key);
    section.page = Math.min(section.page, clamp(clip.page_first));
    section.clips.push(clip);
  }
  if (sections.size < 2) return [];

  const toc = [];
  const ordered = [...sections.values()].sort((a, b) => a.page - b.page || a.no - b.no);
  for (const section of ordered) {
    const title = expandSectionTitle(section.title);
    toc.push({ level: 1, title, page: section.page });

    const byReader = new Map();
    for (const clip of section.clips) {
      const label = subsectionLabel(clip);
      if (!label || label === title) continue;
      if (!byReader.has(clip.reader_name)) byReader.set(clip.reader_name, []);
      byReader.get(clip.reader_name).push({ label, page: clamp(clip.page_first) });
    }
    const best = [...byReader.values()].sort((a, b) => b.length - a.length)[0] || [];
    // Aynı alt başlık (büyük/küçük harf farkıyla da) bir kez, ilk geçtiği sayfayla yazılır.
    const children = new Map();
    for (const item of best.sort((a, b) => a.page - b.page)) {
      const key = item.label.toLocaleLowerCase('tr');
      if (!children.has(key)) children.set(key, item);
    }
    for (const item of children.values()) toc.push({ level: 2, title: item.label, page: item.page });
  }
  return toc;
}

// --- Sayfa blokları -------------------------------------------------------------------------------

const ARABIC_CHAR = /\p{Script_Extensions=Arabic}/u;
const LATIN_LETTER = /[A-Za-zÇĞİÖŞÜÂÎÛÊÔçğıöşüâîûêô]/;
const CLOSING_PUNCTUATION = /^[.,;:!?)\]»”’…–-]+$/;

function tokenKind(token) {
  if (LATIN_LETTER.test(token)) return 'tr';
  if (ARABIC_CHAR.test(token)) return 'ar';
  return 'n';
}

// Türkçe kelime tamamen büyük harfse (en az iki harf) başlık adayıdır.
function isUpperWord(token) {
  const letters = token.replace(/[^A-Za-zÇĞİÖŞÜÂÎÛÊÔçğıöşüâîûêô]/g, '');
  return letters.length >= 2
    && letters === letters.toLocaleUpperCase('tr')
    && letters !== letters.toLocaleLowerCase('tr');
}

// Türkçe parçayı paragraf ve başlıklara böler: 2+ büyük harfli kelime dizisi başlık olur.
function splitHeadings(words) {
  const blocks = [];
  let index = 0;
  while (index < words.length) {
    let end = index;
    while (end < words.length && isUpperWord(words[end])) end++;
    if (end - index >= 2) {
      blocks.push({ t: 'h', text: words.slice(index, end).join(' ') });
      index = end;
      continue;
    }
    const start = index;
    index = Math.max(end, index + 1);
    // Sonraki başlık adayına kadar paragraf.
    while (index < words.length) {
      if (isUpperWord(words[index]) && index + 1 < words.length && isUpperWord(words[index + 1])) break;
      index++;
    }
    blocks.push({ t: 'p', text: words.slice(start, index).join(' ') });
  }
  return blocks;
}

/**
 * Bir sayfanın düz metnini bloklara ayırır: [{ t: 'h' | 'p' | 'ar' | 'resim', text }].
 * Kısa Arapça ifadeler (LONG_ARABIC_WORDS kelimeden az) bulundukları paragrafın içinde kalır.
 */
function segmentPage(text) {
  // 1) Belirteçler: Arapçadan sonra gelen " , " / ",ek" birleştiricisi atılır; Türkçeden sonra gelen
  //    tek başına "," paragraf ayracıdır.
  const tokens = [];
  let lastKind = null;
  for (let token of String(text || '').split(/\s+/).filter(Boolean)) {
    if (token === ',') {
      if (lastKind === 'ar') continue;
      tokens.push({ kind: 'break' });
      continue;
    }
    if (/^,\S/.test(token)) {
      // ",emriyle" Arapçadan sonra ek birleştiricisidir; başka yerde (",(Resim)") ayraç + kelimedir.
      if (lastKind !== 'ar') tokens.push({ kind: 'break' });
      token = token.slice(1);
    }
    const kind = tokenKind(token);
    tokens.push({ kind, text: token });
    if (kind !== 'n') lastKind = kind;
  }

  // 2) Koşular: ardışık Arapça kelimeler bir koşu; yansız belirteçler (noktalama, sayı) önceki koşuya,
  //    açılış işaretleri sonraki koşuya katılır.
  const runs = [];
  let current = null;
  let pending = [];
  const open = kind => {
    current = { kind, words: [] };
    runs.push(current);
  };
  for (const token of tokens) {
    if (token.kind === 'break') {
      if (current) current.words.push(...pending);
      pending = [];
      runs.push({ kind: 'break' });
      current = null;
      continue;
    }
    if (token.kind === 'n') {
      pending.push(token.text);
      continue;
    }
    if (!current || current.kind !== token.kind) {
      const closing = [];
      while (current && pending.length && CLOSING_PUNCTUATION.test(pending[0])) closing.push(pending.shift());
      if (current) current.words.push(...closing);
      open(token.kind);
    }
    current.words.push(...pending, token.text);
    pending = [];
  }
  if (current) current.words.push(...pending);
  else if (pending.length) runs.push({ kind: 'tr', words: pending });

  // 3) Bloklar: uzun Arapça koşular ayrı blok; kısalar komşu Türkçe paragrafa katılır.
  const blocks = [];
  let paragraph = [];
  const flushParagraph = () => {
    if (paragraph.length) blocks.push(...splitHeadings(paragraph));
    paragraph = [];
  };
  for (const run of runs) {
    if (run.kind === 'break') {
      flushParagraph();
      continue;
    }
    const arabicWords = run.kind === 'ar' ? run.words.filter(word => ARABIC_CHAR.test(word)).length : 0;
    if (run.kind === 'ar' && arabicWords >= LONG_ARABIC_WORDS) {
      flushParagraph();
      blocks.push({ t: 'ar', text: run.words.join(' ') });
    } else {
      paragraph.push(...run.words);
    }
  }
  flushParagraph();
  return mergePhotoCaptions(blocks.filter(block => block.text.replace(/[\s,.;:–-]+/g, '')));
}

// Tarihçe-i Hayat'taki fotoğraflar metinde yalnızca "(Resim)" ve ardından açıklama olarak durur:
// ikisi tek bir { t: 'resim', text: açıklama } bloğu olur.
function mergePhotoCaptions(blocks) {
  const merged = [];
  for (let index = 0; index < blocks.length; index++) {
    const block = blocks[index];
    if (block.t === 'p' && /^\(Resim\)$/i.test(block.text.trim())) {
      const next = blocks[index + 1];
      const caption = next?.t === 'p' ? next.text.replace(/^\((.*)\)$/, '$1') : '';
      merged.push({ t: 'resim', text: caption });
      if (caption) index++;
      continue;
    }
    merged.push(block);
  }
  return merged;
}

// --- Belgeler -------------------------------------------------------------------------------------

// Başlık karşılaştırması için sadeleştirme: küçük harf, şapkasız, kesme işaretsiz, tek boşluk.
function foldTitle(text) {
  return String(text || '')
    .toLocaleLowerCase('tr')
    .replace(/[âàá]/g, 'a').replace(/[îìí]/g, 'i').replace(/[ûùú]/g, 'u').replace(/[êé]/g, 'e').replace(/[ôó]/g, 'o')
    .replace(/['’`‘]/g, '')
    .replace(/[:.,;]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const ANCHOR_LOOKAHEAD_PAGES = 3;

/**
 * İçindekiler girdisini metindeki başlığa bağlar: girdi sayfası ve sonraki ANCHOR_LOOKAHEAD_PAGES sayfada
 * başlıkla başlayan ilk blok aranır. Blok yalnız başlıksa başlık (`h`) yapılır; başlıkla başlayan bir
 * paragrafsa başlık + paragraf olarak bölünür. Bulunan girdinin `page` değeri başlığın gerçek sayfası olur
 * ve `block` (sayfadaki blok sırası) eklenir. Klipler bölümü çoğu zaman başlıktan birkaç sayfa önce
 * başlattığından (ör. kitap kapağı, önsöz) bu, içindekileri basılı başlığa yaklaştırır.
 * @param {object[]} toc  buildRisaleToc çıktısı (yerinde güncellenir)
 * @param {Map<number, object[]>} blocksByPage  sayfa → bloklar (yerinde güncellenir)
 * @returns {number} bağlanan girdi sayısı
 */
function anchorTocHeadings(toc, blocksByPage) {
  let anchored = 0;
  let floor = { page: -Infinity, block: -1 };
  for (const entry of toc) {
    const title = foldTitle(entry.title);
    if (!title) continue;
    let found = null;
    for (let page = entry.page; page <= entry.page + ANCHOR_LOOKAHEAD_PAGES && !found; page++) {
      const blocks = blocksByPage.get(page);
      if (!blocks) continue;
      for (let index = 0; index < blocks.length; index++) {
        // Önceki girdinin bağlandığı yerden geriye gidilmez (aynı başlık tekrar eşlenmesin).
        if (page < floor.page || (page === floor.page && index <= floor.block)) continue;
        const block = blocks[index];
        if (block.t === 'ar') continue;
        const folded = foldTitle(block.text);
        if (folded === title) {
          block.t = 'h';
          found = { page, block: index };
          break;
        }
        if (block.t === 'p' && folded.startsWith(`${title} `)) {
          const words = block.text.split(' ');
          const titleWords = entry.title.split(' ').length;
          blocks.splice(index, 1,
            { t: 'h', text: words.slice(0, titleWords).join(' ') },
            { t: 'p', text: words.slice(titleWords).join(' ') });
          found = { page, block: index };
          break;
        }
      }
    }
    if (found) {
      entry.page = found.page;
      entry.block = found.block;
      floor = found;
      anchored++;
    }
  }
  return anchored;
}

/**
 * Risale kitaplarını ve sayfa belgelerini üretir.
 * @param {{ pagesSource: { books: object, datasetSha?: string }, clipsSource: { clips: object[] },
 *           source: object }} input  `source`: kitap belgelerindeki kaynak/lisans bilgisi.
 * @returns {{ books: object[], sections: object[], report: object[] }}
 */
function buildRisaleDocuments({ pagesSource, clipsSource, source }) {
  const books = [];
  const sections = [];
  const report = [];
  RISALE_BOOKS.forEach((meta, order) => {
    const raw = pagesSource.books?.[meta.uid];
    if (!raw?.pages?.length) throw new Error(`${meta.title}: sayfa yok`);
    const pages = [...raw.pages].sort((a, b) => a.page - b.page);
    const firstPage = pages[0].page;
    const lastPage = pages[pages.length - 1].page;
    const clips = (clipsSource.clips || []).filter(clip => clip.book_uid === meta.uid);
    const toc = buildRisaleToc(clips, { firstPage, lastPage });

    const blocksByPage = new Map(pages.map(page => [page.page, segmentPage(page.text)]));
    const anchored = anchorTocHeadings(toc, blocksByPage);
    let headings = 0;
    let arabicBlocks = 0;
    for (const [page, blocks] of blocksByPage) {
      headings += blocks.filter(block => block.t === 'h').length;
      arabicBlocks += blocks.filter(block => block.t === 'ar').length;
      sections.push({ book: meta.slug, index: page, blocks });
    }

    books.push({
      slug: meta.slug,
      title: meta.title,
      author: AUTHOR,
      kind: 'risale',
      collection: 'risale-i-nur',
      order: order + 1,
      unit: 'sayfa',
      firstPage,
      lastPage,
      pageCount: pages.length,
      toc,
      sources: [{ ...source, datasetSha: pagesSource.datasetSha || null }]
    });
    report.push({ title: meta.title, slug: meta.slug, firstPage, lastPage, toc, headings, arabicBlocks, anchored });
  });
  return { books, sections, report };
}

module.exports = {
  LONG_ARABIC_WORDS,
  RISALE_BOOKS,
  anchorTocHeadings,
  buildRisaleDocuments,
  buildRisaleToc,
  expandSectionTitle,
  segmentPage,
  turkishOrdinal
};
