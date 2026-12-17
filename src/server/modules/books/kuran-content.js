'use strict';

// Kur'an kitabının ham kaynaklarını Kitaplık belgelerine çevirir. Saf fonksiyonlar: ağ ve veritabanı
// yok. Kaynakları `scripts/fetch-book-sources.js` indirir, `scripts/import-books.js` MongoDB'ye yazar.
//
// Kaynaklar:
//   - Tanzil Projesi Osmanî hat metni (`sure|ayet|metin` satırları) ve sure/cüz/sayfa/secde verisi
//     (quran-data.xml). Lisans CC BY 3.0: Arapça metin HİÇ DEĞİŞTİRİLMEDEN saklanır (besmele dahil);
//     kaynak ve telif notu kitap belgesinde taşınır.
//   - Elmalılı Muhammed Hamdi Yazır'ın 1938 meali, Vikikaynak sayfalarının wikitext'i.
//
// Üretilen belgeler:
//   books:         { slug, title, kind: 'kuran', unit: 'sure', …, toc, juzs, sources }
//   book_sections: { book, index (sure no), title, ayat: [{ n, ar, meal, page, juz, secde? }], … }
//   `page`: Tanzil'in 604 sayfalık Medine mushafı sayfası; `secde`: Hanefî'ye göre tilavet secdesi.
// Elmalılı bazı ayetleri birlikte çevirmiştir (ör. Şuarâ 76–77): meal ilk ayette durur ve `mealTo`
// taşır, sonraki ayetler `mealFrom` ile o ayete bağlanır, kendi `meal` alanları olmaz.

const TOTAL_AYAT = 6236;
const SURA_COUNT = 114;
const KURAN_SLUG = 'kuran-i-kerim';
const MEALLI_KURAN_SLUG = 'mealli-kuran-i-kerim';
// Tanzil metninde 2–114. surelerin (Tevbe hariç) 1. ayeti besmeleyle başlar; Fâtiha'da besmele 1. ayettir.
// Harekeler bazı surelerde farklı yazıldığından (95 ve 97'de "بِّسْمِ") karşılaştırma harekesiz iskeletle yapılır.
const BESMELE_SKELETON = 'بسم ٱلله ٱلرحمن ٱلرحيم';
const ARABIC_MARKS = /\p{Mn}/gu; // hareke ve Kur'an işaretleri (birleşen işaretler)
const REVELATION_NAMES = { Meccan: 'Mekkî', Medinan: 'Medenî' };
// Tanzil 15 secde ayeti işaretler; "obligatory" türü Şiî fıkhına göredir. Türkiye'deki mushaflar Hanefî
// fıkhına göre 14 tilavet secdesi gösterir (hepsi vacip); Hac 77 Hanefî'de secde ayeti değildir.
const NON_HANAFI_SAJDAS = new Set(['22:77']);

// --- Tanzil ---------------------------------------------------------------------------------------

// `sure|ayet|metin` satırlarını okur; `#` ile başlayan telif notunu ayrıca döndürür.
function parseTanzilText(text) {
  const ayat = new Map();
  const notice = [];
  for (const rawLine of String(text).split(/\r?\n/)) {
    if (rawLine.startsWith('#')) {
      notice.push(rawLine.replace(/^#\s?/, ''));
      continue;
    }
    if (!rawLine.trim()) continue;
    const [sura, aya, ...rest] = rawLine.split('|');
    const body = rest.join('|');
    const suraNo = Number(sura);
    const ayaNo = Number(aya);
    if (!Number.isInteger(suraNo) || !Number.isInteger(ayaNo) || !body.trim()) {
      throw new Error(`Tanzil metninde bozuk satır: ${rawLine.slice(0, 40)}`);
    }
    if (!ayat.has(suraNo)) ayat.set(suraNo, []);
    const list = ayat.get(suraNo);
    if (list.length + 1 !== ayaNo) throw new Error(`Tanzil metninde ${suraNo}:${ayaNo} sırası bozuk`);
    list.push(body);
  }
  const noticeText = notice
    .filter(line => !/^=+$/.test(line.trim()))
    .join('\n')
    .trim();
  if (!/Tanzil Project/.test(noticeText)) throw new Error('Tanzil telif notu metinde yok');
  return { ayat, notice: noticeText };
}

function parseAttributes(fragment) {
  const attrs = {};
  for (const match of fragment.matchAll(/(\w+)="([^"]*)"/g)) attrs[match[1]] = match[2];
  return attrs;
}

function parseTags(xml, tag) {
  return [...String(xml).matchAll(new RegExp(`<${tag}\\s([^>]*?)\\/?>`, 'g'))].map(match => parseAttributes(match[1]));
}

// quran-data.xml → sureler, cüz/sayfa başlangıçları ve secde ayetleri.
function parseTanzilMetadata(xml) {
  const suras = parseTags(xml, 'sura').map(attrs => ({
    index: Number(attrs.index),
    ayas: Number(attrs.ayas),
    name: attrs.name,
    type: attrs.type,
    order: Number(attrs.order)
  }));
  const starts = tag => parseTags(xml, tag).map(attrs => ({
    index: Number(attrs.index),
    sura: Number(attrs.sura),
    aya: Number(attrs.aya)
  }));
  const juzs = starts('juz');
  const pages = starts('page');
  const sajdas = parseTags(xml, 'sajda').map(attrs => ({ sura: Number(attrs.sura), aya: Number(attrs.aya), type: attrs.type }));
  if (suras.length !== SURA_COUNT) throw new Error(`Tanzil verisinde ${suras.length} sure var`);
  if (juzs.length !== 30) throw new Error(`Tanzil verisinde ${juzs.length} cüz var`);
  if (!pages.length) throw new Error('Tanzil verisinde sayfa bilgisi yok');
  return { suras, juzs, pages, sajdas };
}

// --- Elmalılı meali (Vikikaynak) -----------------------------------------------------------------

// Art arda gelen numaraları ardışık koşulara böler: [13, 39] → [[13], [39]], [76, 77] → [[76, 77]].
function consecutiveRuns(numbers) {
  const runs = [];
  for (const n of numbers) {
    const last = runs[runs.length - 1];
    if (last && n === last[last.length - 1] + 1) last.push(n);
    else runs.push([n]);
  }
  return runs;
}

// Bir meal sayfasının wikitext'inden sure numarasını, komşu sayfaları ve meal parçalarını çıkarır.
// Sayfadaki işaretler:
//   `{{kısım||8-9}}` ya da `{{kısım||76}}{{kısım||77}}76,77. …` → birlikte çevrilmiş ayetler: tek parça { from: 76, to: 77 }.
//   `{{kısım||67}}{{kısım||103}}{{kısım||174}}…` → ardışık olmayan numaralar: aynı nakarat her ayete ayrı yazılır.
//   `{{kısım||,}}` (numarasız, bozuk) → o ayet sonrakiyle birlikte çevrilmiştir.
// Aynı ayet aynı metinle ikinci kez geçerse (Vikikaynak'taki kopyalama hatası) atlanır; farklı metinle
// geçerse `duplicates` içinde raporlanır.
function parseMealPage(wikitext) {
  const sura = Number(wikitext.match(/Mushaf sırası,?\s*(\d+)/)?.[1]) || null;
  const neighbour = key => wikitext.match(new RegExp(`\\|${key}\\s*=\\s*\\[\\[([^|\\]]+)`))?.[1]?.trim() || null;
  const markers = [...wikitext.matchAll(/\{\{kısım\|\|(\d+)(?:\s*-\s*(\d+))?\}\}/g)];
  const entries = [];
  const duplicates = [];
  const seen = new Map();
  let pending = [];

  const push = (from, to, text) => {
    const previous = seen.get(from);
    if (previous !== undefined) {
      if (previous !== text) duplicates.push(from);
      return;
    }
    for (let n = from; n <= to; n++) seen.set(n, text);
    entries.push({ from, to, text });
  };

  markers.forEach((marker, index) => {
    const from = Number(marker[1]);
    const to = Number(marker[2] || marker[1]);
    const end = index + 1 < markers.length ? markers[index + 1].index : wikitext.length;
    let text = wikitext.slice(marker.index + marker[0].length, end);
    if (index + 1 === markers.length) text = text.replace(/\n\}\}[\s\S]*$/, '');
    text = text
      .replace(/\{\{kısım\|\|[^}]*\}\}/g, '')
      .replace(/<\/?[a-z][^>]*>/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    for (let n = from; n <= to; n++) pending.push(n);
    if (!text) return;
    // "76,77. …" gibi baştaki ayet numaralarını at (aralık zaten from/to'da).
    text = text.replace(/^\d+(?:\s*[,-]\s*\d+)+\.\s*/, '');
    for (const run of consecutiveRuns(pending)) push(run[0], run[run.length - 1], text);
    pending = [];
  });
  for (const run of consecutiveRuns(pending)) push(run[0], run[run.length - 1], '');
  entries.sort((a, b) => a.from - b.from);
  return { sura, previous: neighbour('önceki'), next: neighbour('sonraki'), entries, duplicates };
}

// Parçaların 1..expected ayetlerini boşluksuz ve tekrarsız kapsadığını denetler.
function checkMealCoverage(entries, expected) {
  const covered = new Array(expected + 1).fill(0);
  const problems = [];
  for (const entry of entries) {
    if (!entry.text) problems.push(`${entry.from}-${entry.to} boş`);
    for (let n = entry.from; n <= entry.to; n++) {
      if (n < 1 || n > expected) problems.push(`fazla ayet ${n}`);
      else covered[n]++;
    }
  }
  const missing = covered.flatMap((count, n) => (n && count === 0 ? [n] : []));
  const repeated = covered.flatMap((count, n) => (count > 1 ? [n] : []));
  if (missing.length) problems.push(`eksik ayetler ${missing.join(', ')}`);
  if (repeated.length) problems.push(`tekrarlanan ayetler ${repeated.join(', ')}`);
  return problems;
}

// Tüm meal sayfalarını sure numarasına göre eşler. Sure numarası notu boş olan sayfalar (ör. En'âm)
// için numara komşu sayfalardan çıkarılır. `ayahCounts`: Map<sureNo, ayetSayısı>.
function parseMealPages(pages, ayahCounts) {
  const parsed = pages.map(page => ({ page, ...parseMealPage(page.wikitext) }));
  const knownByTitle = new Map(parsed.filter(item => item.sura).map(item => [item.page.title, item.sura]));
  for (const item of parsed) {
    if (item.sura) continue;
    const fromPrevious = knownByTitle.get(item.previous);
    const fromNext = knownByTitle.get(item.next);
    item.sura = fromPrevious ? fromPrevious + 1 : fromNext ? fromNext - 1 : null;
  }

  const bySura = new Map();
  const problems = [];
  for (const { page, sura, entries, duplicates } of parsed) {
    if (duplicates.length) {
      problems.push(`Sure ${sura} (${page.title}): farklı metinle tekrarlanan ayetler ${duplicates.join(', ')}`);
    }
    if (!ayahCounts.has(sura)) {
      problems.push(`${page.title}: sure numarası okunamadı (sure sayfası değil)`);
      continue;
    }
    if (bySura.has(sura)) problems.push(`Sure ${sura} iki sayfada: ${bySura.get(sura).page.title} / ${page.title}`);
    bySura.set(sura, { page, entries });
    for (const problem of checkMealCoverage(entries, ayahCounts.get(sura))) {
      problems.push(`Sure ${sura} (${page.title}): ${problem}`);
    }
  }
  for (const sura of ayahCounts.keys()) {
    if (!bySura.has(sura)) problems.push(`Sure ${sura} için meal sayfası yok`);
  }
  return { bySura, problems };
}

// --- Belgeler -------------------------------------------------------------------------------------

// Başlangıç listesinden ({ index, sura, aya }) bir ayetin hangi parçada (sayfa/cüz) olduğunu bulur:
// başlangıcı ayetten önce ya da ayette olan son parça (ikili arama; çağrı sırası önemsizdir).
function createLocator(starts) {
  const sorted = [...starts].sort((a, b) => a.sura - b.sura || a.aya - b.aya);
  return (sura, aya) => {
    let low = 0;
    let high = sorted.length - 1;
    let found = null;
    while (low <= high) {
      const middle = (low + high) >> 1;
      const start = sorted[middle];
      if (start.sura < sura || (start.sura === sura && start.aya <= aya)) {
        found = start.index;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }
    return found;
  };
}

function besmeleKind(sura, firstAyah) {
  if (sura === 1) return 'ayet';
  if (sura === 9) return 'yok';
  if (!firstAyah.replace(ARABIC_MARKS, '').startsWith(`${BESMELE_SKELETON} `)) {
    throw new Error(`Sure ${sura}: 1. ayet besmeleyle başlamıyor`);
  }
  return 'ayet-basi';
}

/**
 * Kur'an kitabını ve sure belgelerini üretir.
 * @param {{ tanzilText: string, metadataXml: string, mealPages: object[], suraNames?: string[],
 *           sources: { tanzil: object, meal: object } }} input
 *   `suraNames[i]`: (i+1). surenin Türkçe adı ("Fâtiha"); yoksa meal sayfa başlığından alınır.
 * @returns {{ books: object[], sections: object[] }}
 */
function buildKuranDocuments({ tanzilText, metadataXml, mealPages, suraNames = [], sources }) {
  const { ayat, notice } = parseTanzilText(tanzilText);
  const metadata = parseTanzilMetadata(metadataXml);
  const ayahCounts = new Map(metadata.suras.map(sura => [sura.index, sura.ayas]));

  const total = [...ayat.values()].reduce((sum, list) => sum + list.length, 0);
  const wrong = metadata.suras.filter(sura => ayat.get(sura.index)?.length !== sura.ayas);
  if (total !== TOTAL_AYAT || wrong.length) {
    throw new Error(`Tanzil metni eksik: ${total} ayet; uyuşmayan sureler: ${wrong.map(sura => sura.index).join(', ')}`);
  }

  const meal = parseMealPages(mealPages, ayahCounts);
  if (meal.problems.length) throw new Error(`Meal eksik ya da bozuk:\n - ${meal.problems.join('\n - ')}`);

  const pageOf = createLocator(metadata.pages);
  const juzOf = createLocator(metadata.juzs);
  const sajdas = new Set(metadata.sajdas
    .map(sajda => `${sajda.sura}:${sajda.aya}`)
    .filter(key => !NON_HANAFI_SAJDAS.has(key)));

  const sections = metadata.suras.map(sura => {
    const mealPage = meal.bySura.get(sura.index);
    const title = (suraNames[sura.index - 1] || mealPage.page.title.replace(/^Kur'an\//, ''))
      .replace(/\s+Suresi$/i, '')
      .trim();
    const mealByAyah = new Map();
    for (const entry of mealPage.entries) {
      mealByAyah.set(entry.from, entry);
      for (let n = entry.from + 1; n <= entry.to; n++) mealByAyah.set(n, { linkedTo: entry.from });
    }

    const list = ayat.get(sura.index).map((ar, offset) => {
      const n = offset + 1;
      const item = { n, ar };
      const entry = mealByAyah.get(n);
      if (entry.linkedTo) {
        item.mealFrom = entry.linkedTo;
      } else {
        item.meal = entry.text;
        if (entry.to > entry.from) item.mealTo = entry.to;
      }
      item.page = pageOf(sura.index, n);
      item.juz = juzOf(sura.index, n);
      if (sajdas.has(`${sura.index}:${n}`)) item.secde = true;
      return item;
    });

    return {
      book: KURAN_SLUG,
      index: sura.index,
      title,
      arabicTitle: sura.name,
      revelation: REVELATION_NAMES[sura.type] || sura.type,
      revelationOrder: sura.order,
      besmele: besmeleKind(sura.index, list[0].ar),
      ayahCount: list.length,
      firstPage: list[0].page,
      lastPage: list[list.length - 1].page,
      ayat: list
    };
  });

  const toc = sections.map(section => ({
    index: section.index,
    title: section.title,
    arabicTitle: section.arabicTitle,
    ayahCount: section.ayahCount,
    revelation: section.revelation,
    page: section.firstPage,
    juz: section.ayat[0].juz
  }));
  const juzs = metadata.juzs.map(juz => ({ index: juz.index, sure: juz.sura, ayet: juz.aya, page: pageOf(juz.sura, juz.aya) }));
  const bookSources = [
    { ...sources.tanzil, notice },
    sources.meal
  ];

  const book = {
    slug: KURAN_SLUG,
    title: "Kur'an-ı Kerim",
    kind: 'kuran',
    unit: 'sure',
    defaultView: 'arapca',
    sectionCount: sections.length,
    ayahCount: TOTAL_AYAT,
    pageCount: metadata.pages.length,
    toc,
    juzs,
    sources: bookSources
  };
  // Mealli Kur'an aynı sure belgelerini kullanır; yalnızca açılış görünümü farklıdır.
  const mealliBook = {
    slug: MEALLI_KURAN_SLUG,
    title: "Mealli Kur'an-ı Kerim",
    kind: 'kuran',
    unit: 'sure',
    contentOf: KURAN_SLUG,
    defaultView: 'meal',
    sectionCount: sections.length,
    ayahCount: TOTAL_AYAT,
    pageCount: metadata.pages.length,
    sources: bookSources
  };

  return { books: [book, mealliBook], sections };
}

module.exports = {
  BESMELE_SKELETON,
  KURAN_SLUG,
  MEALLI_KURAN_SLUG,
  TOTAL_AYAT,
  buildKuranDocuments,
  checkMealCoverage,
  consecutiveRuns,
  createLocator,
  parseMealPage,
  parseMealPages,
  parseTanzilMetadata,
  parseTanzilText
};
