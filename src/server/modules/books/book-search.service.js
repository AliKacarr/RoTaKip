'use strict';

// Kitaplık › Ara: kitapların metninde arama (Risale sayfaları ve hâşiyeleri, Kur'an ayetleri ve meali,
// Cevşen, Tesbihat, evrad kitapları). Metinler sunucu açılınca bellekte toplanır; sürümü (contentVersion) değişen kitap tek
// başına yeniden okunur, bu sırada aramalar eski dizinle sürer. Eşleşme özgün metin üzerinde aranır: sorgunun
// her harfi, ayarlara göre denk sayılan harflerin sınıfına çevrilir (k → [kK], c → [cCçÇ], a → [aAâÂ] …).
// Hız için her birimin bir de "anahtar" kopyası tutulur (küçük harf, işaretsiz, ç→c ı→i, tırnaksız): sorgu
// kelimesinin anahtarı orada geçmiyorsa birimde eşleşme olamaz, düzenli ifade hiç çalıştırılmaz.

const { SECTIONS_COLLECTION } = require('./book.service');

const SEARCHABLE_KINDS = new Set(['kuran', 'risale', 'cevsen', 'tesbihat', 'evrad']);
const MODES = new Set(['all', 'exact', 'any']);
const MIN_QUERY_LETTERS = 2;
const MAX_QUERY_LENGTH = 100;
const MAX_WORDS = 8;
const PAGE_SIZE = 30;
// Bir birimde (paragraf, ayet) en fazla bu kadar eşleşme işaretlenir.
const MAX_RANGES = 40;
const EXCERPT_BEFORE = 70;
const EXCERPT_AFTER = 170;
// `full=1`: sonucun önizleme paneli için paragrafın (çok uzunsa eşleşme çevresinin) tamamı.
const PARAGRAPH_BEFORE = 900;
const PARAGRAPH_AFTER = 2400;

const APOSTROPHES = new Set(["'", '’', '‘', 'ʼ', '`', '´']);
const APOSTROPHE_CLASS = "['’‘ʼ`´]";
// Harekeler, tatvil ve Kur'an'daki durak işaretleri harflerin arasında atlanır.
const ARABIC_MARKS = '[\\u0610-\\u061A\\u0640\\u064B-\\u065F\\u0670\\u06D6-\\u06ED\\u08D3-\\u08FF]*';
const ARABIC_GROUPS = ['اأإآٱٲٳ', 'يىیئ', 'هةۃ', 'وؤ', 'كک'];
// "Benzer harfler" açıkken birbirine denk sayılan Türkçe harfler.
const SIMILAR = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' };
// "Şapkalılar" açıkken atlanan işaretler: düzeltme (â î û), ayrıca uzatma, dik ve ters vurgu.
// Çengel (ç ş), kısa (ğ) ve iki nokta (ö ü) harfin kendisidir, atlanmaz.
const HAT_MARKS = /[\u0300\u0301\u0302\u0304]/g;
const LATIN_LETTERS = 'abcçdefgğhıijklmnoöpqrsştuüvwxyzâêîôûáàéèíìóòúùäëïÿñ';
const WORD_START = '(?<![\\p{L}\\p{M}\\p{N}])';
const QUERY_PUNCTUATION = /["“”«»()[\]{}.,;:!?…]/g;
// Yalnız tek karakter sınanır (charKey); birleşik karakter uyarısı burada geçersizdir.
// eslint-disable-next-line no-misleading-character-class
const ARABIC_MARK = new RegExp(ARABIC_MARKS.slice(0, -1));
const ARABIC_BASE = new Map(ARABIC_GROUPS.flatMap(group => [...group].map(char => [char, group[0]])));

// Ön eleme anahtarı: bütün ayarlar açıkken denk sayılan harfler aynı anahtara düşer, aradaki atlanan
// işaretler (harekeler, şapkalar, tırnaklar) düşer. Sorgu düzeni hangi ayarla kurulursa kurulsun eşleştiği
// metnin anahtarı sorgu kelimesinin anahtarını içerir; tersi gerekmez (son karar düzenli ifadenindir).
const keyCache = new Map();

function charKey(char) {
  let value = keyCache.get(char);
  if (value !== undefined) return value;
  if (APOSTROPHES.has(char) || ARABIC_MARK.test(char) || /\p{M}/u.test(char)) value = '';
  else {
    value = char.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i');
    value = [...value].map(item => ARABIC_BASE.get(item) || item).join('');
  }
  keyCache.set(char, value);
  return value;
}

// Tek parça (düz) dize üretilir: karakter karakter `+=` birleştirme bellekte binlerce küçük parça bırakır.
function searchKey(text) {
  return text.replace(/[^]/gu, charKey);
}

function letterKey(char, options) {
  let key = char.toLocaleLowerCase('tr');
  if (options.hats) key = key.normalize('NFD').replace(HAT_MARKS, '').normalize('NFC');
  if (options.similar) key = key.replace(/[çğıöşü]/g, letter => SIMILAR[letter]);
  return key;
}

function escapeClassChar(char) {
  return /[\\\]^-]/.test(char) ? `\\${char}` : char;
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

const classCache = new Map();

// Sorgudaki bir Latin harfinin karşılığı: ayarlara göre aynı anahtara düşen bütün büyük/küçük harfler.
function latinClass(char, options) {
  const cacheKey = `${char}|${options.hats ? 1 : 0}${options.similar ? 1 : 0}`;
  if (classCache.has(cacheKey)) return classCache.get(cacheKey);
  const key = letterKey(char, options);
  const variants = new Set([char, char.toLocaleLowerCase('tr'), char.toLocaleUpperCase('tr')]);
  for (const letter of LATIN_LETTERS) {
    if (letterKey(letter, options) !== key) continue;
    variants.add(letter);
    variants.add(letter.toLocaleUpperCase('tr'));
  }
  const value = `[${[...variants].filter(item => [...item].length === 1).map(escapeClassChar).join('')}]`;
  classCache.set(cacheKey, value);
  return value;
}

function arabicClass(char) {
  const group = ARABIC_GROUPS.find(item => item.includes(char));
  return group ? `[${group}]` : escapeRegex(char);
}

// Bir kelimenin deseni. Arapça kelime harflerin arasındaki harekeleri atlar ve kelime içinde de aranır
// (bitişik "و" ve "ال" ekleri yüzünden); Latin kelime yalnız kelime başında eşleşir.
function wordPattern(word, options) {
  let pattern = '';
  let letters = 0;
  let arabic = false;
  for (const char of word) {
    if (APOSTROPHES.has(char)) {
      if (!options.quotes) pattern += APOSTROPHE_CLASS;
      continue;
    }
    if (/\p{M}/u.test(char)) continue;
    if (/\p{Script=Arabic}/u.test(char)) {
      arabic = true;
      pattern += arabicClass(char) + ARABIC_MARKS;
      letters += 1;
      continue;
    }
    if (/\p{L}/u.test(char)) {
      if (options.quotes && letters) pattern += `${APOSTROPHE_CLASS}?`;
      pattern += latinClass(char, options) + (options.hats ? '\\p{M}*' : '');
      letters += 1;
      continue;
    }
    pattern += escapeRegex(char);
  }
  return { pattern, letters, arabic };
}

function readFlag(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  return value === true || value === '1' || value === 'true';
}

/**
 * Sorgu ve ayarlardan arama düzenekleri. Geçersiz sorguda { error: 'short' | 'long' }.
 * mode: 'all' (kelimelerin tümü), 'exact' (aynen yazıldığı gibi), 'any' (herhangi biri).
 */
function buildMatcher(query, settings = {}) {
  const text = typeof query === 'string' ? query.normalize('NFC').trim() : '';
  if (text.length > MAX_QUERY_LENGTH) return { error: 'long' };
  const mode = MODES.has(settings.mode) ? settings.mode : 'all';
  const options = {
    quotes: readFlag(settings.quotes, true),
    hats: readFlag(settings.hats, true),
    similar: readFlag(settings.similar, true)
  };
  const words = text.replace(QUERY_PUNCTUATION, ' ').split(/\s+/).filter(Boolean).slice(0, MAX_WORDS)
    .map(word => ({ word, ...wordPattern(word, options) }))
    .filter(item => item.letters && item.pattern);
  const letters = words.reduce((sum, item) => sum + item.letters, 0);
  if (letters < MIN_QUERY_LETTERS) return { error: 'short' };

  const toRegex = item => new RegExp((item.arabic ? '' : WORD_START) + item.pattern, 'gu');
  const joined = mode === 'exact' || words.length === 1;
  const regexes = joined
    ? [new RegExp((words[0].arabic ? '' : WORD_START) + words.map(item => item.pattern).join('[^\\p{L}\\p{M}\\p{N}]+'), 'gu')]
    : words.map(toRegex);
  // Her düzenin ön eleme anahtarları: birleşik düzende bütün kelimeler, ayrı düzenlerde kendi kelimesi.
  const wordKeys = words.map(item => searchKey(item.word)).map(key => (key ? [key] : []));
  const keys = joined ? [wordKeys.flat()] : wordKeys;
  return { mode: regexes.length === 1 ? 'exact' : mode, options, words: words.map(item => item.word), regexes, keys };
}

function hasMatch(regex, text) {
  regex.lastIndex = 0;
  return regex.test(text);
}

// `key`: birimin searchKey'i (dizinde hazır). Verilmezse ön eleme atlanır, yalnız düzenli ifade bakar.
function testUnit(matcher, text, key) {
  if (!text) return false;
  const test = (regex, index) => (key === undefined || matcher.keys[index].every(word => key.includes(word)))
    && hasMatch(regex, text);
  if (matcher.mode === 'any') return matcher.regexes.some(test);
  return matcher.regexes.every(test);
}

// Metindeki eşleşme aralıkları (sıralı, çakışanlar birleşik).
function matchRanges(matcher, text) {
  const ranges = [];
  for (const regex of matcher.regexes) {
    regex.lastIndex = 0;
    let found;
    let count = 0;
    while ((found = regex.exec(text)) && count < MAX_RANGES) {
      ranges.push([found.index, found.index + found[0].length]);
      count += 1;
      if (!found[0].length) regex.lastIndex += 1;
    }
  }
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [];
  for (const range of ranges) {
    const last = merged.at(-1);
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([...range]);
  }
  return merged;
}

// İlk eşleşmenin çevresinden kelime sınırına oturan kısa bir alıntı ve alıntıdaki işaret aralıkları.
function buildExcerpt(text, ranges, { before = EXCERPT_BEFORE, after = EXCERPT_AFTER } = {}) {
  const [firstStart, firstEnd] = ranges[0];
  let start = Math.max(0, firstStart - before);
  let end = Math.min(text.length, Math.max(firstEnd, firstStart + after));
  if (start > 0) {
    const space = text.indexOf(' ', start);
    if (space >= 0 && space < firstStart) start = space + 1;
  }
  if (end < text.length) {
    const space = text.lastIndexOf(' ', end);
    if (space > firstEnd) end = space;
  }
  const prefix = start > 0 ? '…' : '';
  const body = text.slice(start, end).replace(/\s+/g, ' ');
  const excerpt = prefix + body + (end < text.length ? '…' : '');
  // Boşluklar teke indirildiğinden ofsetler özgün metinden alıntıdaki yerine çevrilir.
  const offsets = [];
  let cursor = prefix.length;
  let previousSpace = false;
  for (let index = start; index <= end; index += 1) {
    offsets[index - start] = cursor;
    if (index === end) break;
    const space = /\s/.test(text[index]);
    if (!(space && previousSpace)) cursor += 1;
    previousSpace = space;
  }
  const highlights = ranges
    .filter(([from, to]) => to > start && from < end)
    .map(([from, to]) => [offsets[Math.max(from, start) - start], offsets[Math.min(to, end) - start]])
    .filter(([from, to]) => to > from);
  return { excerpt, highlights };
}

function sectionTitleAt(book, page) {
  let title = '';
  for (const item of book?.toc || []) {
    if (item.level !== 1 || item.page > page) continue;
    title = item.title;
  }
  return title;
}

function locationLabel(book, unit) {
  const { position } = unit;
  if (book.kind === 'kuran') return `${unit.sure || `${position.sure}. sure`} · ${position.ayet}. ayet${unit.field === 'meal' ? ' · Meal' : ''}`;
  const title = sectionTitleAt(book, position.page);
  let label;
  if (book.unit === 'vakit') label = title || `${position.page}. vakit`;
  else if (book.unit === 'bab') label = title || `Bölüm ${position.page}`;
  else label = [`Sayfa ${position.page}`, title].filter(Boolean).join(' · ');
  return position.footnote ? `${label} · Hâşiye` : label;
}

// Sonuç kartının iki ucu: solda bölüm (sure, söz, vakit…), sağda yer (sayfa, ayet).
function hitPlace(book, unit) {
  const { position } = unit;
  const note = position.footnote ? ' · Hâşiye' : '';
  if (book.kind === 'kuran') {
    return { heading: unit.sure || `${position.sure}. sure`, spot: `${position.ayet}. ayet${unit.field === 'meal' ? ' · Meal' : ''}` };
  }
  const title = sectionTitleAt(book, position.page);
  if (book.unit === 'vakit') return { heading: title || `${position.page}. vakit`, spot: note.slice(3) };
  if (book.unit === 'bab') return { heading: title || `Bölüm ${position.page}`, spot: note.slice(3) };
  return { heading: title || book.title, spot: `s. ${position.page}${note}` };
}

// Bir kitabın aranabilir birimleri: Risale/Cevşen/Tesbihat'ta blok (paragraf) ve alanları, hâşiyeler ayrı;
// Kur'an'da ayetin Arapçası ve meali.
function sectionUnits(book, section) {
  const units = [];
  const add = (text, position, field, extra = {}) => {
    if (typeof text === 'string' && text.trim()) units.push({ text, position, field, ...extra });
  };
  if (book.kind === 'kuran') {
    for (const ayah of section.ayat || []) {
      const position = { sure: section.index, ayet: ayah.n };
      add(ayah.ar, position, 'arabic', { sure: section.title });
      add(ayah.meal, position, 'meal', { sure: section.title });
    }
    return units;
  }
  (section.blocks || []).forEach((block, index) => {
    const position = { page: section.index, step: index + 1 };
    let main = block.text;
    const notes = section.risaleLayout?.[index]?.notes;
    if (typeof main === 'string' && notes?.length) {
      let cursor = 0;
      main = '';
      for (const note of notes) {
        main += block.text.slice(cursor, note.start);
        cursor = note.end;
        add(note.text, { ...position, footnote: note.label }, 'text');
      }
      main = (main + block.text.slice(cursor)).replace(/\s+/g, ' ');
    }
    add(main, position, block.t === 'ar' ? 'arabic' : 'text');
    add(block.arabic, position, 'arabic');
    add(block.transliteration, position, 'text');
    add(block.translation, position, 'text');
  });
  return units;
}

// risaleLayout bir nesnedir ({ "<blok>": { lines, styles, notes } }); satır/stil bilgisi aramada gerekmez ve
// verinin çoğunu tutar. Sunucuda yalnız hâşiyesi olan blokların `notes` alanı bırakılır.
const LAYOUT_NOTES = {
  $cond: [
    { $eq: [{ $type: '$risaleLayout' }, 'object'] },
    {
      $arrayToObject: {
        $map: {
          input: {
            $filter: {
              input: { $objectToArray: '$risaleLayout' },
              cond: { $gt: [{ $size: { $ifNull: ['$$this.v.notes', []] } }, 0] }
            }
          },
          in: { k: '$$this.k', v: { notes: '$$this.v.notes' } }
        }
      }
    },
    '$$REMOVE'
  ]
};

const SECTION_PROJECTION = {
  _id: 0, book: 1, index: 1, title: 1, blocks: 1, risaleLayout: LAYOUT_NOTES, 'ayat.n': 1, 'ayat.ar': 1, 'ayat.meal': 1
};

function bookVersion(book) {
  return `${book.slug}:${book.contentVersion || ''}`;
}

function createBookSearchService({ getCollection, bookService }) {
  // Hazır dizin: { version, entries: [{ book, units }] }. `entries` kitap sırasındadır.
  let index = null;
  let loading = null;
  // Kitap başına hazır birimler: sürümü değişmeyen kitap yeniden okunmaz.
  const unitCache = new Map();

  async function searchableBooks() {
    const listed = (await bookService.listBooks()).filter(book => SEARCHABLE_KINDS.has(book.kind) && !book.contentOf);
    const books = await Promise.all(listed.map(book => bookService.getBook(book.slug)));
    return books.filter(Boolean);
  }

  async function build(books, version) {
    const missing = books.filter(book => unitCache.get(book.slug)?.version !== bookVersion(book));
    if (missing.length) {
      const collection = await getCollection(SECTIONS_COLLECTION);
      const sections = await collection
        .find({ book: { $in: missing.map(book => book.slug) } }, { projection: SECTION_PROJECTION })
        .toArray();
      const bySlug = new Map(missing.map(book => [book.slug, []]));
      for (const section of sections) bySlug.get(section.book)?.push(section);
      for (const book of missing) {
        const units = bySlug.get(book.slug)
          .sort((a, b) => a.index - b.index)
          .flatMap(section => sectionUnits(book, section));
        for (const unit of units) unit.key = searchKey(unit.text);
        unitCache.set(book.slug, { version: bookVersion(book), units });
      }
    }
    const slugs = new Set(books.map(book => book.slug));
    for (const slug of unitCache.keys()) if (!slugs.has(slug)) unitCache.delete(slug);
    return { version, entries: books.map(book => ({ book, units: unitCache.get(book.slug).units })) };
  }

  function rebuild(books, version) {
    if (loading?.version === version) return loading.promise;
    const promise = build(books, version).then(value => {
      index = value;
      return value;
    }, error => {
      // Eski dizinle aranmaya devam edilirken yenileme düştüyse bir sonraki arama yeniden dener.
      if (index) console.warn('Kitap arama dizini yenilenemedi:', error?.message || error);
      throw error;
    }).finally(() => {
      if (loading?.promise === promise) loading = null;
    });
    promise.catch(() => {});
    loading = { version, promise };
    return promise;
  }

  // Dizin hazırsa hemen döner; bir kitabın sürümü değiştiyse o kitap arka planda yenilenir. Yalnız hiç
  // dizin yokken (sunucu yeni açıldıysa) kurulması beklenir.
  async function loadIndex() {
    const books = await searchableBooks();
    const version = books.map(bookVersion).join('|');
    if (index?.version === version) return index;
    const promise = rebuild(books, version);
    return index || promise;
  }

  /**
   * Arama. `books`: virgülle ayrılmış kitap adları (boşsa hepsi). `offset`: sayfalama başlangıcı.
   * `limit`: sayfadaki sonuç sayısı (0–PAGE_SIZE; 0 yalnız sayıları ister). `full`: her sonuca
   * önizleme için paragrafın tamamı (`paragraph: { excerpt, highlights }`) eklenir.
   * Dönüş: { total, counts: { slug: n }, offset, next, hits: [{ slug, title, position, location, heading,
   * spot, excerpt, highlights, arabic }] } ya da { error }.
   */
  async function search({ q, books, mode, quotes, hats, similar, offset, limit, full } = {}) {
    const matcher = buildMatcher(q, { mode, quotes, hats, similar });
    if (matcher.error) return { error: matcher.error };
    const start = Number.isInteger(Number(offset)) && Number(offset) > 0 ? Math.min(Number(offset), 1e6) : 0;
    const size = limit === undefined || limit === null || limit === '' || !Number.isInteger(Number(limit))
      ? PAGE_SIZE
      : Math.min(PAGE_SIZE, Math.max(0, Number(limit)));
    const withParagraph = readFlag(full, false);
    const wanted = typeof books === 'string' && books.trim()
      ? new Set(books.split(',').map(slug => slug.trim()).filter(Boolean))
      : null;
    const { entries } = await loadIndex();
    const counts = {};
    const hits = [];
    let total = 0;
    for (const { book, units } of entries) {
      if (wanted && !wanted.has(book.slug)) continue;
      let count = 0;
      for (const unit of units) {
        if (!testUnit(matcher, unit.text, unit.key)) continue;
        if (total >= start && hits.length < size) {
          const ranges = matchRanges(matcher, unit.text);
          if (ranges.length) {
            const hit = {
              slug: book.slug,
              title: book.title,
              position: unit.position,
              location: locationLabel(book, unit),
              ...hitPlace(book, unit),
              arabic: unit.field === 'arabic',
              ...buildExcerpt(unit.text, ranges)
            };
            if (withParagraph) hit.paragraph = buildExcerpt(unit.text, ranges, { before: PARAGRAPH_BEFORE, after: PARAGRAPH_AFTER });
            hits.push(hit);
          }
        }
        total += 1;
        count += 1;
      }
      if (count) counts[book.slug] = count;
    }
    return {
      query: q.trim(),
      mode: matcher.mode,
      words: matcher.words,
      total,
      counts,
      offset: start,
      next: size && start + size < total ? start + size : null,
      hits
    };
  }

  // Sunucu açılınca ve arama ekranı açılınca: ilk aramayı beklemeden metinler belleğe alınmaya başlar.
  function warm() {
    loadIndex().catch(error => console.warn('Kitap arama dizini hazırlanamadı:', error?.message || error));
  }

  function clearCache() {
    index = null;
    loading = null;
    unitCache.clear();
  }

  return { clearCache, search, warm };
}

module.exports = {
  PAGE_SIZE,
  buildExcerpt,
  buildMatcher,
  createBookSearchService,
  matchRanges,
  searchKey,
  sectionUnits,
  testUnit
};
