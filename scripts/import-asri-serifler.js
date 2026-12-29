// Tesbihat › Araçlar › Aşr-ı Şerifler'in verisini üretir (bir kez çalıştırılır; metinler elle yazılmaz):
//
//   node scripts/import-asri-serifler.js   # public/asri-serifler.json yazar
//
// Arapça metin ve meal, Kitaplık'taki Kur'an-ı Kerim'den (book_sections; Türkiye mushaflarının imlâsı, Açık
// Kuran, ve Diyanet Vakfı meali) olduğu gibi alınır. Okunuş, Tanzil'deki Türkçe çeviriyazıdır (Muhammet Abay, tr.transliteration; ticari
// olmayan kullanım, kaynak bağlantısı görünümün altındadır). Çeviriyazının bilimsel harfleri (ḥ, ẕ, ṣ…)
// Tesbihat'taki okunuşun yazımına çevrilir; kelimeler ve durak yerleri değişmez.
// Listeye aşır eklenirse public/fragments/tesbihat.html'deki bağlantısı da eklenir.

const fs = require('node:fs');
const path = require('node:path');

const OUTPUT_FILE = path.join(__dirname, '..', 'public', 'asri-serifler.json');
const QURAN_SLUG = 'kuran-i-kerim';
const TRANSLITERATION_URL = sure => `https://api.alquran.cloud/v1/surah/${sure}/tr.transliteration`;

const PASSAGES = Object.freeze([
  { key: 'layestevi', name: 'Layestevî', sure: 59, from: 20, to: 24 },
  { key: 'lekad-sadakallahu', name: 'Lekad Sadakallâhu', sure: 48, from: 27, to: 28 },
  { key: 'levenzelna', name: 'Levenzelnâ', sure: 59, from: 21, to: 24 },
  { key: 'ayetel-kursi', name: 'Âyetel Kürsî', sure: 2, from: 255, to: 255 },
  { key: 'amenerrasulu', name: 'Âmenerrasûlü', sure: 2, from: 285, to: 286 },
  { key: 'yasin', name: 'Yâsîn', sure: 36, from: 1, to: 83 },
  { key: 'isra', name: 'İsrâ', sure: 17, from: 1, to: 7 },
  { key: 'bakara', name: 'Bakara', sure: 2, from: 183, to: 186 },
  { key: 'al-i-imran', name: 'Âl-i İmrân', sure: 3, from: 190, to: 194 },
  { key: 'hucurat', name: 'Hucurât', sure: 49, from: 13, to: 18 },
  { key: 'amme', name: 'Amme (Nebe)', sure: 78, from: 1, to: 40 }
]);

// Çeviriyazının Arapça metne uymayan iki yazımı (bütün ayetler harf harf karşılaştırıldı).
const CORRECTIONS = Object.freeze({
  '36:55': ['lcennehi-lyevme', 'lcenneti-lyevme'],
  '78:40': ['lmerü', "lmer'ü"]
});

const LETTERS = Object.freeze({ ḥ: 'h', ḫ: 'h', ẕ: 'z', ż: 'z', ḍ: 'd', ṣ: 's', ŝ: 's', ṭ: 't', ḳ: 'k', g: 'ğ' });
const VOWELS = 'aeıioöuüâîû';

function capitalize(text) {
  return text.replace(/^\p{L}/u, letter => letter.toLocaleUpperCase('tr-TR'));
}

// "hüve-lleẕî" → "hüve'llezî", "fi-ssemâvâti" → "fi's-semâvâti", "ya`lemü" → "ya'lemü", "fe`alime" → "fealime"
function toTurkishSpelling(source) {
  const text = source.trim()
    // Kalın harflerden sonraki kısa i, ı okunur (ṣirâṭ → sırât).
    .replace(/([ṣḍṭżḳḫ])i/gu, '$1ı')
    .replace(/[ḥḫẕżḍṣŝṭḳg]/gu, letter => LETTERS[letter])
    // Vasıl: harf-i tarif ayrı yazılır; lafzatullah, ism-i mevsul ve fiillerde (ttebea, ttehaze…) ayrılmaz.
    .replace(/-(?=ll(?:âh|ez|et)|tt(?:eb|eh|ek))/gu, "'")
    .replace(/-l['`]/gu, "'l-")
    .replace(/-l(?=l|[^\s'`l])/gu, "'l-")
    .replace(/-([^\s'`l])(?=\1)/gu, "'$1-")
    .replace(/(?<=\p{L})-`/gu, "'")
    // Kalan tireler hemze-i vasıldır (kîle-dhuli → kîle'dhuli); harf-i tarifin ve "yâ-sîn"in tiresi kalır.
    .replace(/(?<=\p{L}{2,})-(?=\p{L})/gu, (_, offset, whole) => (/^yâ-sîn/u.test(whole) ? '-' : "'"))
    // Ayın: kelime başında ve iki ünlü arasında yazılmaz.
    .replace(/`/gu, (_, offset, whole) => {
      const before = whole[offset - 1] || ' ';
      const after = whole[offset + 1] || ' ';
      return !/\p{L}/u.test(before) || (VOWELS.includes(before) && VOWELS.includes(after)) ? '' : "'";
    })
    .replace(/(^|\s)allâh/gu, '$1Allâh');
  return text.split(/(?<=\.)\s+/u).map(capitalize).join(' ');
}

async function fetchTransliteration(sure) {
  const response = await fetch(TRANSLITERATION_URL(sure), { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`Okunuş alınamadı: ${sure}. sure (${response.status})`);
  const { data } = await response.json();
  return new Map(data.ayahs.map(ayah => [ayah.numberInSurah, ayah.text]));
}

function buildAyah(section, ayah, transliteration) {
  const [wrong, right] = CORRECTIONS[`${section.index}:${ayah.n}`] || ['', ''];
  const okunus = toTurkishSpelling((transliteration.get(ayah.n) || '').replace(wrong, right));
  if (!ayah.ar || !okunus) throw new Error(`Eksik ayet: ${section.index}:${ayah.n}`);
  if (!ayah.meal && !ayah.mealFrom) throw new Error(`Eksik meal: ${section.index}:${ayah.n}`);
  // Sure başındaki besmele metinde ilk ayete bitişiktir; görünümde eûzü-besmele ayrı yazılır.
  const ar = ayah.n === 1 && section.besmele === 'ayet-basi' ? ayah.ar.split(' ').slice(4).join(' ') : ayah.ar;
  return {
    n: ayah.n, ar, okunus,
    ...(ayah.meal && { meal: ayah.meal }),
    ...(ayah.mealTo && { mealTo: ayah.mealTo })
  };
}

async function buildData(sections) {
  const bySure = new Map(sections.map(section => [section.index, section]));
  const verse = (sure, n) => bySure.get(sure).ayat.find(ayah => ayah.n === n).ar;
  // Kelimeler harekesiz iskeletiyle bulunur, metindeki yazımıyla alınır.
  const pick = (text, skeletons) => {
    const words = text.split(' ');
    const bare = words.map(word => word.replace(/[\p{M}\u0640]/gu, '').replace(/ٱ/gu, 'ا').replace(/أ/gu, 'ا'));
    const start = bare.findIndex((_, index) => skeletons.every((skeleton, i) => bare[index + i] === skeleton));
    if (start < 0) throw new Error(`Eûzü metni kaynakta bulunamadı: ${skeletons.join(' ')}`);
    return words.slice(start, start + skeletons.length).join(' ');
  };
  const sures = [...new Set(PASSAGES.map(passage => passage.sure))];
  const transliterations = new Map(await Promise.all(sures.map(async sure => [sure, await fetchTransliteration(sure)])));
  return {
    // Eûzü de mushaftaki yazımıyla ayetlerden alınır (Bakara 67, Nahl 98), besmele Fâtiha 1'dir.
    opening: {
ar: [`${pick(verse(2, 67), ['اعوذ', 'بالله'])} ${pick(verse(16, 98), ['من', 'الشيطان', 'الرجيم'])}`, verse(1, 1)],
      okunus: ["Eûzü billâhi mine'ş-şeytâni'r-racîm.", 'Bismillâhirrahmânirrahîm.']
    },
    passages: PASSAGES.map(passage => {
      const section = bySure.get(passage.sure);
      const ayat = section.ayat.filter(ayah => ayah.n >= passage.from && ayah.n <= passage.to);
      if (ayat.length !== passage.to - passage.from + 1) throw new Error(`Eksik ayet: ${passage.name}`);
      return {
        ...passage, sureName: section.title,
        ayat: ayat.map(ayah => buildAyah(section, ayah, transliterations.get(passage.sure)))
      };
    })
  };
}

async function main() {
  require('dotenv').config({ quiet: true });
  const { MongoClient } = require('mongodb');
  const client = new MongoClient(process.env.MONGO_URI);
  try {
    await client.connect();
    const sures = [...new Set([1, 16, ...PASSAGES.map(passage => passage.sure)])];
    const sections = await client.db(process.env.DB_NAME).collection('book_sections')
      .find({ book: QURAN_SLUG, index: { $in: sures } }, { projection: { index: 1, title: 1, besmele: 1, 'ayat.n': 1, 'ayat.ar': 1, 'ayat.meal': 1, 'ayat.mealTo': 1, 'ayat.mealFrom': 1 } })
      .toArray();
    const data = await buildData(sections);
    fs.writeFileSync(OUTPUT_FILE, `${JSON.stringify(data)}\n`);
    console.log(`${data.passages.length} aşır, ${data.passages.reduce((sum, passage) => sum + passage.ayat.length, 0)} ayet yazıldı.`);
  } finally {
    await client.close();
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { PASSAGES, buildData, toTurkishSpelling };
