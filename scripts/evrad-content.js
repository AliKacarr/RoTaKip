'use strict';

// Evrad kitaplarının (Hizbü'l-Hakaik, Hizbü'l-Kur'an, Celcelûtiye, Kenzü'l-Arş) kaynak metnini kitap kaydına
// ve bölümlere çevirir; ağ ve veritabanı işi import-evrad.js'tedir.
// Bloklar: { t: 'ar' }, { t: 'meal' }, { t: 'h' } ve { t: 'not' }. `ayet` taşıyan Arapça blok Kur'an ayetidir.
// Ayetler ve sureler kaynaktaki yazımdan değil, Kitaplık'taki Kur'an metninden ve mealinden alınır.
const { createHash } = require('node:crypto');

const ORNAMENT = '❁';
const SECTION_LETTERS = 3500;
const MARK = '[\\u064B-\\u0655\\u0670]';
const ARABIC_LETTER = /[\u0621-\u063A\u0641-\u064A\u0671-\u06D3]/g;
const ARABIC_MARK = /[\u064B-\u0655\u0670]/g;
const LATIN_LETTER = /[A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû]/g;

const HIZBUL_HAKAIK_PARTS = [
  { key: 'istigfar', title: 'İstiğfar ve Sureler' },
  { key: 'cevsen', title: 'Cevşenü\'l-Kebîr' },
  { key: 'evrad', title: 'Evrâd-ı Kudsiyye', group: 10 },
  { key: 'delail', title: 'Delâilü\'n-Nur' },
  { key: 'sekine', title: 'Sekîne' },
  { key: 'veysel', title: 'Münâcât-ı Veysel Karanî' },
  { key: 'tercuman', title: 'Duâ-i Tercümân-ı İsm-i A\'zam' },
  { key: 'ismi-azam', title: 'Duâ-i İsm-i A\'zam' },
  { key: 'munacat', title: 'Münâcâtü\'l-Kur\'an', quiet: true },
  { key: 'tahmidiye', title: 'Tahmidiye' },
  { key: 'hulasa', title: 'Hülâsatü\'l-Hülâsa' },
  { key: 'dualar', title: 'Dualar' }
];
// İlk bölümdeki sureler: kaynaktaki başlık → Kur'an'daki yeri.
const SURES = {
  'Yasin Suresi': { title: 'Yâsîn Suresi', sure: 36 },
  'Fetih Suresi': { title: 'Fetih Suresi', sure: 48 },
  'Rahman Suresi': { title: 'Rahmân Suresi', sure: 55 },
  'Haşir Suresinin Ahiri': { title: 'Haşir Suresinin Ahiri', sure: 59, from: 20, besmele: true },
  Tebareke: { title: 'Mülk (Tebâreke) Suresi', sure: 67 },
  Nebe: { title: 'Nebe\' Suresi', sure: 78 }
};
// Hizbü'l-Kur'an'a bir kısmı alınan ayetler (basılı nüshadan doğrulandı). Parçalar ayetin ve mealin içinde aranır.
const PARTIAL_AYAT = {
  '3:19': { ar: ['اِنَّ', 'الْاِسْلَامُ'], meal: 'Allah nezdinde hak din İslâm’dır.' },
  '5:15': { ar: ['قَدْ', null], meal: 'Gerçekten size Allah’tan bir nur, apaçık bir kitap geldi.' },
  '39:17': {
    ar: ['فَبَشِّرْ', null],
    meal: '(Ey Muhammed!) Dinleyip de sözün en güzeline uyan kullarımı müjdele. İşte Allah’ın doğru yola ilettiği kimseler onlardır. Gerçek akıl sahipleri de onlardır.'
  },
  '41:47': {
    ar: ['اِلَيْهِ', 'بِعِلْمِه'],
    meal: 'Kıyamet gününün bilgisi, O’na havale edilir. O’nun bilgisi dışında hiçbir meyve (çekirdeği) kabuğunu yarıp çıkamaz, hiçbir dişi gebe kalmaz ve doğurmaz.'
  }
};
const HIZBUL_KURAN_COUNT = { sures: 97, ayat: 1863 };
const KENZ_LINES = 183;
// Kenzü'l-Arş kaynağındaki yazım hataları ("في" her yerde "ف" olmuş); her düzeltme ikinci nüshada (Nurpedia) aynen vardır.
const KENZ_FIXES = [
  ['(^|\\s)فِ(?=\\s)', '$1فِي'],
  ['(\\s)فِهِ(?=\\s)', '$1فِيهِ'],
  ['الَّةِ تَجْرٖي', 'الَّتِي تَجْرِي'],
  ['كُلّ۪ي سُوَرِ', 'كُلِّ سُوَرِ'],
  ['مِيكٰااِيلَ', 'مِيكَائِيلَ'],
  ['الْكَرّوُبِيُّنَ', 'الْكَرُوبِيِّينَ'],
  ['^وَأَسْئَلُكَ بَرَٓاءَةٌ', 'وَأَسْئَلُكَ بِحَقِّ بِحُرْمَةِ بَرَٓاءَةٌ'],
  ['حَرْفِ آلٰافِ', 'حَرْفِ الْأَلِفِ'],
  ['حَرْفِ البَّاءِ', 'حَرْفِ الْبَاءِ'],
  ['حَرْفِ الجِّيمِ', 'حَرْفِ الْجِيمِ'],
  ['حَرْفِ الحَّاءِ', 'حَرْفِ الْحَاءِ'],
  ['حَرْفِ الخَّاءِ', 'حَرْفِ الْخَاءِ'],
  // Harf sayıları: "… أَلْفِ مَوْضِعٍ" ikinci nüshada bu harflerde binler (آلَافِ), şunlarda iki bindir (أَلْفَيْ).
  ['(حَرْفِ (?:التَّاءِ|الْجِيمِ|الْحَاءِ|الدَّالِ|الرَّاءِ|الزَّاءِ|السِّينِ|الشِّينِ|الْعَيْنِ|الْفَاءِ|الْقَافِ|الْكَافِ|الْوٰاوِ) .*)أَلْفِ(?= مَوْضِعٍ)', '$1آلَافِ', 13],
  ['(حَرْفِ (?:الْخَاءِ|الذَّالِ|الصَّادِ|الضّادِ) .*)أَلْفِ(?= مَوْضِعٍ)', '$1أَلْفَيْ', 4]
].map(([pattern, value, times = 0]) => ({ pattern: new RegExp(pattern.normalize('NFC'), 'gu'), value: value.normalize('NFC'), times }));

function contentVersion(data) {
  return createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0, 16);
}

function count(text, pattern) {
  return (text.match(pattern) || []).length;
}

function skeleton(text) {
  // eslint-disable-next-line no-misleading-character-class -- hemze işareti tek başına da silinir
  return text.normalize('NFKC').replace(/[\p{M}\u0640\u200C]/gu, '').replace(/[ٱأإآاىيئوؤءٔ\s]/gu, '').replace(/ة/g, 'ه');
}

function arabicDigits(number) {
  return String(number).replace(/\d/g, digit => String.fromCharCode(0x0660 + Number(digit)));
}

// Sunum biçimli (birleşik) harfler düz harfe çevrilir. Kaynakta harekesi bir sonraki uzatma harfine yazılmış
// harfler ("لاَ", "اِلىَ", "هاَ") harekesini geri alır: "لَا", "اِلَى", "هَا". Harfler değişmez.
function cleanArabic(value) {
  return value.normalize('NFKC')
    .replace(/[\u00AD\uFEFF\u200E\u200F]/g, '')
    .replace(/^\s*#+/, '')
    // Birleşik "لآَ": med işareti elifle kaynaşmış; lamın harekesiyle birlikte lama döner (لَٓا).
    .replace(new RegExp(`(?<![اٱ])لآ(${MARK}+)|(?<=[اٱ])لآ(${MARK}*\\u0651${MARK}*)`, 'gu'), (_match, a, b) => `ل${a || b}\u0653ا`)
    .replace(/\u200C(?=\s|$|[^\p{L}])/gu, '')
    .replace(/\u0640(?=ه|\u0670)/g, '')
    .replace(new RegExp(`\\s(${MARK}+)(ل)`, 'gu'), ' $2$1')
    // "اْلاٰ": takının cezmi elife yazılmış; lama aittir (الْاٰ).
    .replace(/اْل(?![\u064B-\u0655\u0670])/gu, 'الْ')
    .replace(new RegExp(`(ل)(ا)(${MARK}+)`, 'gu'), (match, lam, alef, marks, offset, text) =>
      // "ال" takısından sonraki "اَ" kelimenin kendi elifidir (الْاَ… yerine الاَ… yazılmışsa).
      (/[اٱ]$/u.test(text.slice(0, offset)) && !marks.includes('\u0651') ? match : lam + marks + alef))
    .replace(new RegExp(`([بتثجحخدذرزسشصضطظعغفقكلمنهيو])(?:(ا)(\\u064E\\u0653?)|(و)(\\u064F)|([ىي])([\\u064E\\u0650]))(?!${MARK})`, 'gu'),
      (match, letter, a, am, w, wm, y, ym, offset, text) => {
        // "و" ve "ي" ünsüz de olabilir: yalnız harekesiz, kelime ortası/sonu bir harften sonra taşınır.
        if (/[وي]/u.test(letter)) return match;
        if (letter === 'ل' && /[اٱ]$/u.test(text.slice(0, offset)) && a) return match;
        return letter + (am || wm || ym) + (a || w || y);
      })
    .replace(/([\u064B-\u0652])\1+/gu, '$1')
    .replace(/\s*[٭*]\s*/gu, ` ${ORNAMENT} `)
    .replace(/(\S)﴿/gu, '$1 ﴿')
    .replace(/﴾(?=[^\s.،])/gu, '﴾ ')
    .replace(/\s+/g, ' ').trim()
    .replace(new RegExp(`^(?:${ORNAMENT} )+|(?: ${ORNAMENT})+$`, 'gu'), '');
}

function cleanTurkish(value) {
  return value.normalize('NFC').replace(/[\u00AD\u200C\uFEFF]/g, '').replace(/^[*#:]+\s*/, '').replace(/'{2,}/g, '')
    .replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').replace(/\s+([,;:!?])/g, '$1').trim();
}

function unwrapWiki(line) {
  return line.replace(/\{\{Arabi\|([^{}]*)\}\}/g, '$1').replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/&[lr]arr;/g, '').trim();
}

// Vikimetni başlıklara ayırır: [{ title, blocks }]. İlk başlıktan önceki satırlar `title: ''` altındadır.
function parseWiki(text) {
  // Dipnot, içinde geçtiği paragrafın ardına ayrı paragraflar olarak konur.
  const source = text.replace(/\(Haşiye<ref>([\s\S]*?)<\/ref>\)/g, (_match, note) => `(Hâşiye)\n\nHâşiye: ${note}`);
  const groups = [{ title: '', blocks: [] }];
  for (const raw of source.split('\n')) {
    const line = raw.trim();
    const heading = /^(=+)\s*(.*?)\s*\1$/.exec(line);
    if (heading) {
      if (heading[1].length > 1) groups.push({ title: heading[2], blocks: [] });
      continue;
    }
    if (!line || /^-+$/.test(line) || /^''(?!')/.test(line) || /^\[\[(?:Kategori|Dosya):/.test(line) || line.startsWith('<div')) continue;
    const plain = unwrapWiki(line);
    const compatible = plain.normalize('NFKC');
    const arabic = count(compatible, ARABIC_LETTER);
    if (!arabic && !count(plain, LATIN_LETTER)) {
      // Yalnız işaret/rakam taşıyan Arapça satır (okuma sayısı).
      if (/[٠-٩]/.test(compatible)) groups.at(-1).blocks.push({ t: 'ar', text: cleanArabic(plain) });
      continue;
    }
    if (!count(plain, LATIN_LETTER)) {
      const vocalized = count(compatible, ARABIC_MARK) / arabic > 0.2;
      groups.at(-1).blocks.push({ t: 'ar', text: cleanArabic(plain), ...(!vocalized && { note: true }) });
    } else {
      groups.at(-1).blocks.push({ t: 'meal', text: cleanTurkish(plain) });
    }
  }
  return groups.filter(group => group.title || group.blocks.length);
}

// ---------- Kur'an metninden bloklar ----------

function quranIndex(sections) {
  if (sections.length !== 114) throw new Error('Kur’an için 114 sure gerekli.');
  return new Map(sections.map(section => [section.index, section]));
}

function splitBesmele(section, ayah) {
  if (section.besmele !== 'ayet-basi' || ayah.n !== 1) return { besmele: '', text: ayah.ar };
  const words = ayah.ar.split(' ');
  return { besmele: words.slice(0, 4).join(' '), text: words.slice(4).join(' ') };
}

function partialText(text, { ar }) {
  const words = text.split(' ');
  // Hareke sırası iki metinde farklı olabilir (şedde-üstün); karşılaştırma NFC ile yapılır.
  const plain = words.map(word => word.normalize('NFC'));
  const [first, last] = ar.map(word => word && word.normalize('NFC'));
  const starts = plain.map((word, index) => (word === first ? index : -1)).filter(index => index >= 0);
  const start = last === null ? starts.at(-1) : starts[0];
  const end = last === null ? words.length - 1 : plain.findIndex((word, index) => index >= start && word.startsWith(last));
  if (start === undefined || end < start) throw new Error('Kısmî ayetin sınırı bulunamadı: ' + first);
  // Kesilen yerdeki durak işareti kalır, sonraki kelime alınmaz.
  return words.slice(start, end + 1).join(' ');
}

function ayahBlocks(section, numbers, { partial = {}, besmele = false } = {}) {
  const selected = new Set(numbers);
  const blocks = [];
  if (besmele) blocks.push({ t: 'ar', text: 'بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّح۪يمِ' });
  for (const n of numbers) {
    const ayah = section.ayat[n - 1];
    if (ayah?.n !== n) throw new Error(`Ayet bulunamadı: ${section.index}:${n}`);
    const part = partial[`${section.index}:${n}`];
    const { besmele: opening, text } = splitBesmele(section, ayah);
    if (opening) blocks.push({ t: 'ar', text: opening });
    blocks.push({
      t: 'ar', ayet: n,
      text: `${part ? partialText(text, part) : text} ﴿${arabicDigits(n)}﴾${ayah.secde ? ' ۩' : ''}`
    });
    // Birkaç ayetin ortak meali bir kez, ilk seçili ayetin altında yazılır.
    const from = ayah.mealFrom || n;
    if (from !== n && selected.has(from)) continue;
    const owner = section.ayat[from - 1];
    if (!owner.meal) throw new Error(`Meal bulunamadı: ${section.index}:${n}`);
    if (part && !owner.meal.includes(part.meal)) throw new Error(`Kısmî ayetin meali değişmiş: ${section.index}:${n}`);
    const range = owner.mealTo ? `${from}-${owner.mealTo}` : n;
    blocks.push({ t: 'meal', text: `${range} - ${part ? part.meal : owner.meal}` });
  }
  return blocks;
}

// ---------- Kitap kaydı ----------

// Gruplar ([{ level, title, blocks, heading, newSection }]) okuma bölümlerine paylaştırılır; fihrist kurulur.
function assemble(book, groups) {
  const sections = [];
  const toc = [];
  let size = 0;
  for (const group of groups) {
    if (!sections.length || group.newSection || size >= SECTION_LETTERS) {
      sections.push({ index: sections.length + 1, blocks: [] });
      size = 0;
    }
    const { index, blocks } = sections.at(-1);
    for (const entry of group.toc) {
      toc.push({ level: entry.level, title: entry.title, page: index, ...(blocks.length && { block: blocks.length }) });
      if (entry.heading) blocks.push({ t: 'h', text: entry.title, ...(entry.level === 1 && { part: true }) });
    }
    blocks.push(...group.blocks);
    size += group.blocks.reduce((sum, block) => sum + block.text.length, 0);
  }
  for (const section of sections) {
    if (!section.blocks.length || section.blocks.some(block => !block.text)) throw new Error(`${book.title}: ${section.index}. bölüm boş.`);
  }
  const value = {
    kind: 'evrad', collection: 'evrad', unit: 'bab', defaultView: 'arapca', ...book,
    firstPage: 1, lastPage: sections.length, sectionCount: sections.length, toc
  };
  return { book: { ...value, contentVersion: contentVersion({ value, sections }) }, sections };
}

function groupTitle(part, title) {
  if (part.key === 'cevsen') return title === 'Dua' ? 'Kapanış Duası' : title.replace('Ukde', 'Bâb');
  if (part.key === 'delail') return title === 'Ayet' ? 'Salavât Ayeti' : title.replace('Salavat', 'Salavât');
  return title;
}

// Aynı parçadaki `size` kısmı tek başlıkta toplar: "1–10. Kısım".
function joinGroups(groups, size, unit) {
  const joined = [];
  for (let index = 0; index < groups.length; index += size) {
    const chunk = groups.slice(index, index + size);
    joined.push({ title: `${index + 1}–${index + chunk.length}. ${unit}`, blocks: chunk.flatMap(group => group.blocks), quiet: true });
  }
  return joined;
}

function verifySure(blocks, section, from) {
  const source = skeleton(blocks.filter(block => block.t === 'ar').map(block => block.text).join(' ').replace(/﴿[^﴾]*﴾/g, ' '));
  const expected = section.ayat.filter(ayah => ayah.n >= from).map(ayah => skeleton(ayah.ar.replace(/[\u06D6-\u06ED]/g, '')));
  const missing = expected.filter(text => !source.includes(text)).length;
  if (missing > expected.length * 0.2) throw new Error(`${section.title} suresi kaynaktaki metinle uyuşmuyor (${missing}/${expected.length}).`);
  return missing;
}

function buildHizbulHakaik(pages, quranSections, sources) {
  const quran = quranIndex(quranSections);
  const groups = HIZBUL_HAKAIK_PARTS.flatMap(part => {
    if (!pages[part.key]) throw new Error('Bölüm eksik: ' + part.title);
    const parsed = parseWiki(pages[part.key]);
    const intro = parsed[0].title ? [] : parsed.shift().blocks;
    let items = parsed.map(group => {
      const target = part.key === 'istigfar' && SURES[group.title];
      if (!target) return { title: groupTitle(part, group.title), blocks: group.blocks, quiet: part.quiet || /Kısım$/.test(group.title) };
      const section = quran.get(target.sure);
      const from = target.from || 1;
      verifySure(group.blocks, section, from);
      const numbers = section.ayat.filter(ayah => ayah.n >= from).map(ayah => ayah.n);
      return { title: target.title, blocks: ayahBlocks(section, numbers, { besmele: target.besmele }) };
    });
    if (part.group) items = joinGroups(items, part.group, 'Kısım');
    const first = { toc: [{ level: 1, title: part.title, heading: true }], blocks: intro, newSection: true };
    return [first, ...items.map(item => ({
      toc: [{ level: 2, title: item.title, heading: !item.quiet }], blocks: item.blocks
    }))];
  });
  return assemble({ slug: 'hizbul-hakaik', title: 'Hizbü\'l-Hakaik', order: 1, hasMeal: true, sources }, groups);
}

function mealEdition(base) {
  const { slug, title, order } = base.book;
  const shared = { ...base.book };
  // Fihrist, bölümleri paylaşılan kitaptan okunur (book.service.js).
  delete shared.toc;
  return { ...shared, slug: 'mealli-' + slug, title: 'Mealli ' + title, order: order + 1, contentOf: slug, defaultView: 'meal' };
}

function buildHizbulKuran(page, quranSections, sources) {
  const quran = quranIndex(quranSections);
  const groups = [];
  let total = 0;
  for (const chunk of page.split(/^===(?=\s*\d+\.)/m).slice(1)) {
    const index = Number(/^\s*(\d+)\./.exec(chunk)[1]);
    const numbers = [...chunk.matchAll(/\[\[Dosya:[^\]]*? (\d+)(?: \((?!Resim)[^)]*\))?\.png\]\]/g)].map(match => Number(match[1]));
    const section = quran.get(index);
    if (!section || !numbers.length || numbers.some((n, i) => i && n <= numbers[i - 1])) {
      throw new Error('Hizbü’l-Kur’an ayet sırası bozuk: ' + index + '. sure');
    }
    total += numbers.length;
    groups.push({
      toc: [{ level: 1, title: `${section.title} Suresi`, heading: true }], newSection: true,
      blocks: ayahBlocks(section, numbers, { partial: PARTIAL_AYAT })
    });
  }
  if (groups.length !== HIZBUL_KURAN_COUNT.sures || total !== HIZBUL_KURAN_COUNT.ayat) {
    throw new Error(`Hizbü’l-Kur’an ${groups.length} sure, ${total} ayet; beklenen 97 sure, 1863 ayet.`);
  }
  return assemble({ slug: 'hizbul-kuran', title: 'Hizbü\'l-Kur\'an', order: 3, hasMeal: true, sources }, groups);
}

function buildCelcelutiye(page, sources) {
  // 84. beytin ardındaki iki çizgi arası, sitenin okuma sırasına dair notudur; kasidenin metni değildir.
  const [intro, ...verses] = parseWiki(page.replace(/^----\s*$[\s\S]*?^(?==)/m, ''));
  if (verses.length !== 122) throw new Error('Celcelûtiye için 122 beyit gerekli, bulunan: ' + verses.length);
  for (const block of [intro, ...verses].flatMap(group => group.blocks)) {
    // Nüsha açıklamaları Arapça beyitlerin arasındadır; Arapça görünümde de kalır.
    if (block.t === 'meal' && /^\((?:Nüsha|Üstad)|^veya$/.test(block.text)) block.t = 'not';
  }
  const groups = joinGroups(verses, 10, 'Beyitler').map((group, index) => ({
    toc: [{ level: 1, title: group.title }], newSection: true, blocks: index ? group.blocks : [...intro.blocks, ...group.blocks]
  }));
  return assemble({ slug: 'celcelutiye', title: 'Celcelûtiye', order: 4, hasMeal: true, sources }, groups);
}

function buildKenzulArs(html, sources) {
  const lines = html.replace(/<(script|style)[\s\S]*?<\/\1>/g, '').replace(/<br[^>]*>|<\/p>|<\/div>/g, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').split('\n').map(line => line.replace(/\s+/g, ' ').trim())
    .filter(line => count(line, ARABIC_LETTER) > 8 && !count(line, LATIN_LETTER));
  const start = lines.findIndex(line => skeleton(line) === skeleton('بسم الله الرحمن الرحيم'));
  const prayer = start < 0 ? [] : lines.slice(start);
  if (prayer.length !== KENZ_LINES) throw new Error(`Kenzü’l-Arş ${KENZ_LINES} satır olmalı, bulunan: ${prayer.length}`);
  const texts = prayer.map(cleanArabic);
  for (const { pattern, value, times } of KENZ_FIXES) {
    const changed = texts.filter((text, index) => {
      texts[index] = text.replace(pattern, value);
      return texts[index] !== text;
    }).length;
    if (!changed || (times && changed !== times)) throw new Error(`Kenzü’l-Arş kaynağı değişmiş, düzeltme tutmadı (${changed}): ${value}`);
  }
  const blocks = texts.map(text => ({ t: 'ar', text }));
  const parts = [
    { title: 'Sureler Hürmetine', from: 0, to: 115 },
    { title: 'Kur\'an ve Harfleri Hürmetine', from: 115, to: 149 },
    { title: 'Peygamberler ve Esmâ Hürmetine', from: 149, to: 182 },
    { title: 'Son Dua', from: 182, to: KENZ_LINES }
  ];
  return assemble({ slug: 'kenzul-ars', title: 'Kenzü\'l-Arş', order: 5, sources }, parts.map((part, index) => ({
    toc: [{ level: 1, title: part.title }], newSection: index > 0, blocks: blocks.slice(part.from, part.to)
  })));
}

module.exports = {
  HIZBUL_HAKAIK_PARTS, PARTIAL_AYAT, assemble, ayahBlocks, buildCelcelutiye, buildHizbulHakaik, buildHizbulKuran, buildKenzulArs,
  cleanArabic, cleanTurkish, mealEdition, parseWiki
};
