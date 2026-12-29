'use strict';

// Açık Kuran'ın Arapça metnini (Türkiye mushaflarının imlâsı, Diyanet kodlaması) okuma metnine çevirir.
// Harf ve hareke eklenmez, çıkarılmaz; yalnız kaynaktaki biçim kusurları giderilir ve sonuç, önceki metinle
// (Tanzil) ünsüz ünsüz karşılaştırılır. İşaretleri sayfada src/client/shared/arabic-marks.js çizer.

/* eslint-disable no-misleading-character-class -- Birleşen işaretler burada bilerek tek tek aranır. */
const SURE_COUNT = 114;
const NO_BESMELE = new Set([1, 9]);
const MARK = '\\u064B-\\u0659\\u0670\\u06D4\\u06D6-\\u06DC\\u06DF-\\u06E8\\u06EA-\\u06ED';
const PAUSES = '\\u06D6-\\u06DC\\u06DF\\u06E0\\u06E2';
// Sıra: hemze, şedde, harekeler, med, çeken esre (alt elif), alta yazılanlar, duraklar.
const MARK_ORDER = ['\u0654', '\u0651', null, '\u0653', '\u06EA', '\u06EB\u06EC\u06D4\u06E3', '\u06D6\u06D7\u06D8\u06D9\u06DA\u06DB\u06DC\u06DF\u06E0\u06E2\u06E8'];
// İmlâsı gerçekten farklı olan ayetler: bitişik/ayrı yazılan nûn (نُنْجِي, مِمَّا, وَاَنْ لَوِ).
const SPELLING_DIFFERS = new Set(['21:88', '63:10', '72:16']);

function markRank(mark) {
  const rank = MARK_ORDER.findIndex(group => group?.includes(mark[0]));
  return rank < 0 ? 2 : rank;
}

function sortMarks(marks) {
  // Alt mim (06ED) ardından gelen durak karakteriyle birlikte tek okuyuş notudur (imâle, işmâm…).
  const list = marks.match(/\u06ED[\u06D6-\u06DA]|./gsu);
  return list.map((mark, index) => ({ mark, index, rank: mark[0] === '\u06ED' ? 5 : markRank(mark) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index).map(item => item.mark).join('');
}

function cleanAyah(source) {
  return String(source)
    .replace(/[\s\u00A0\u202F]+/gu, ' ')
    .replace(/\u0656/g, '\u06EA')
    // Kelimeden kopuk durak, ait olduğu kelimeye bağlanır.
    .replace(new RegExp(` ([${MARK}]+) ?`, 'gu'), '$1 ')
    // Birleşmeyi engelleyen karakter yalnız gerektiği yerde kalır (اِلْ‌يَاس۪ينَ).
    .replace(new RegExp(`(?<![بتثجحخسشصضطظعغفقكلمنهيئ][${MARK}]*)\\u200C|\\u200C(?![\\u0621-\\u064A])`, 'gu'), '')
    // Şedde ve tenvin okunmayan elifin değil, harfin üstündedir: عَدُواًّ → عَدُوًّا
    .replace(/ا(?:\u064B\u0651|\u0651\u064B)/gu, '\u0651\u064Bا')
    .replace(new RegExp(`[${MARK}]{2,}`, 'gu'), sortMarks)
    // Sekte işareti harflerin birleşmesini keser, kelimenin sonuna alınır: مَرْقَدِنَ۔اۢ → مَرْقَدِنَا۔ۢ
    .replace(/\u06D4ا/gu, 'ا\u06D4')
    // Kelimenin ortasına düşen durak sona alınır (اَذًۙى), sonraki kelimeye yapışan durak ayrılır (مُقْتَصِدٌۜوَمَا).
    .replace(new RegExp(`(?<!\\u06ED)([${PAUSES}]+)([اىي])(?= |$)`, 'gu'), '$2$1')
    .replace(new RegExp(`(?<!\\u06ED)([${PAUSES}])(?=[\\u0621-\\u064A])`, 'gu'), '$1 ')
    // Türk mushaflarında kelime sonundaki yâ noktasızdır.
    .replace(new RegExp(`ي(?=[${MARK}]*(?:$| ))`, 'gu'), 'ى')
    .trim();
}

// Okunuşu değiştirmeyen imlâ farkları (elif, hemze yazımı, vav/yâ) düşünce kalan ünsüzler.
function consonants(text) {
  return text.replace(/[^\u0621-\u064A]/gu, '').replace(/[\u0621-\u0627\u0640\u0648-\u064A]/gu, '').replace(/ة/g, 'ه');
}

function withoutBesmele(section, ayah) {
  return ayah.n === 1 && section.besmele === 'ayet-basi' ? ayah.ar.split(' ').slice(4).join(' ') : ayah.ar;
}

// `surahs`: sure sırasıyla Açık Kuran cevaplarının `data` alanları. Yeni metinli sureleri döndürür.
function applyTurkishSpelling(sections, surahs) {
  if (sections.length !== SURE_COUNT || surahs.length !== SURE_COUNT) throw new Error('114 sure gerekli.');
  const besmele = cleanAyah(surahs[0].verses[0].verse);
  if (besmele.split(' ').length !== 4) throw new Error('Besmele okunamadı.');
  return sections.map((section, i) => {
    const { verses } = surahs[i];
    if (section.index !== i + 1 || surahs[i].id !== i + 1 || verses.length !== section.ayat.length) {
      throw new Error('Sure uyuşmuyor: ' + section.index);
    }
    if ((section.besmele === 'ayet-basi') === NO_BESMELE.has(section.index)) throw new Error('Besmele bilgisi uyuşmuyor: ' + section.index);
    const ayat = section.ayat.map((ayah, index) => {
      const key = section.index + ':' + ayah.n;
      const verse = verses[index];
      const text = cleanAyah(verse.verse);
      if (verse.verse_number !== ayah.n || !text) throw new Error('Ayet sırası uyuşmuyor: ' + key);
      if (!SPELLING_DIFFERS.has(key) && consonants(text) !== consonants(withoutBesmele(section, ayah))) {
        throw new Error('Ayetin harfleri önceki metinle uyuşmuyor: ' + key);
      }
      return { ...ayah, ar: ayah.n === 1 && section.besmele === 'ayet-basi' ? besmele + ' ' + text : text };
    });
    return { ...section, ayat };
  });
}

module.exports = { applyTurkishSpelling, cleanAyah, consonants };
