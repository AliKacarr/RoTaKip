'use strict';

const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const verseIndex = require('./elmalili-verse-index.json');

const TRANSLATIONS = {
  diyanet_vakfi: 'Diyanet Vakfı',
  hayrat_nesriyat: 'Hayrat Neşriyat',
  omer_nasuhi_bilmen: 'Ömer Nasuhi Bilmen'
};
const PRAYERS = { sabah: 'Sabah', ogle: 'Öğle', ikindi: 'İkindi', aksam: 'Akşam', yatsi: 'Yatsı' };
const PARTS = {
  ana: 'Namaz Sonrası Tesbihat',
  'ozel-dua': 'Kelime-i Tevhid ve Salavât',
  esma: 'Esmâ-i Hüsnâ Duası',
  'kapanis-suresi': 'Bitiriş Sûresi'
};
const TAFSIR_NAME = 'Elmalılı Muhammed Hamdi Yazır';

function contentVersion(data) {
  return createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0, 16);
}

function buildTesbihat(documents) {
  const toc = [];
  const sections = Object.entries(PRAYERS).map(([vakit, title], i) => {
    const page = i + 1;
    const steps = type => documents.find(doc => doc.vakit === vakit && doc.tur === type)?.adimlar;
    const arabic = steps('arapca-uzun');
    const pronunciation = steps('uzun');
    if (!arabic?.length || arabic.length !== pronunciation?.length) {
      throw new Error(title + ' tesbihatı eksik veya okunuşla eşleşmiyor.');
    }
    toc.push({ level: 1, title: title + ' Tesbihatı', page });
    const blocks = [];
    for (const [index, step] of arabic.entries()) {
      const other = pronunciation[index];
      if (!step.metin?.trim() || !other.metin?.trim() || step.bolum !== other.bolum || step.tur !== other.tur) {
        throw new Error(title + ' tesbihatında adımlar eşleşmiyor: ' + (index + 1));
      }
      if (step.bolum !== arabic[index - 1]?.bolum) {
        const heading = PARTS[step.bolum] || step.bolum;
        toc.push({ level: 2, title: heading, page, block: blocks.length });
        blocks.push({ t: 'h', text: heading });
      }
      if (step.tur === 'turkce') {
        blocks.push({ t: 'p', text: step.metin });
      } else if (step.tur === 'arapca') {
        blocks.push({ t: 'ar', text: step.metin }, { t: 'pronunciation', text: other.metin });
      } else {
        throw new Error('Bilinmeyen tesbihat adımı: ' + step.tur);
      }
    }
    return { index: page, blocks };
  });
  const book = {
    slug: 'tesbihat', title: 'Tesbihat', kind: 'tesbihat', unit: 'vakit', collection: 'kuran',
    firstPage: 1, lastPage: sections.length, sectionCount: sections.length, toc
  };
  return { book: { ...book, contentVersion: contentVersion({ book, sections }) }, sections };
}

// Yalnızca aralığı açıkça belirtilen ve bütün ayetlerde aynı olan ortak meali bir kez göster.
function translationRows(verses, key) {
  const texts = verses.map(verse => {
    const text = verse.turkish?.[key]?.trim();
    if (!text) throw new Error('Eksik meal: ' + key + ' ' + verse.verseKey);
    return text;
  });
  return texts.map((text, i) => {
    const range = /^\((\d+)-(\d+)\)\s*/.exec(text);
    if (range) {
      const first = Number(range[1]);
      const last = Number(range[2]);
      if (first > 0 && first <= i + 1 && i + 1 <= last && last <= texts.length && first < last
          && texts.slice(first - 1, last).every(value => value === text)) {
        return first === i + 1 ? { meal: text.slice(range[0].length), mealTo: last } : { mealFrom: first };
      }
    }
    return { meal: text };
  });
}

function translateSection(section, verses) {
  if (section.ayat.length !== verses.length || section.ayahCount !== verses.length) {
    throw new Error('Ayet sayısı uyuşmuyor, sure ' + section.index);
  }
  const translations = Object.fromEntries(Object.keys(TRANSLATIONS).map(key => [key, translationRows(verses, key)]));
  const ayat = section.ayat.map((ayah, i) => {
    const verse = verses[i];
    const key = section.index + ':' + (i + 1);
    if (ayah.n !== i + 1 || !ayah.ar || verse.verseKey !== key || verse.verseNumber !== ayah.n) {
      throw new Error('Ayet sırası uyuşmuyor: ' + key);
    }
    // Eski istemciler de varsayılan meali okuyabilsin. Eski ayet aralıkları taşınmaz.
    const base = { ...ayah };
    delete base.meal;
    delete base.mealFrom;
    delete base.mealTo;
    delete base.translations;
    return {
      ...base, ...translations.diyanet_vakfi[i],
      translations: {
        hayrat_nesriyat: translations.hayrat_nesriyat[i],
        omer_nasuhi_bilmen: translations.omer_nasuhi_bilmen[i]
      }
    };
  });
  return { ...section, ayat };
}

// Kaynakta numaralar hem mealde hem tefsirde tekrar eder, bazı ayetler birlikte açıklanır.
// Dizin: [ilk ayet, ilk paragraf (0 tabanlı), bitiş (hariç), yalnızca meal (1)].
function buildTafsir(section, markdown, entry = verseIndex[section.index]) {
  const [heading, rule, ...body] = markdown.replace(/\\([^\p{L}\p{N}\s])/gu, '$1').trim().split(/\r?\n\s*\r?\n/);
  if (!heading.startsWith(section.index + '-') || !/^-+$/.test(rule) || !/^-+(?:\s*:::)?$/.test(body.at(-3))) {
    throw new Error('Geçersiz tefsir başlığı, sure ' + section.index);
  }
  const text = body.slice(0, -3).map(value => value.replace(/\s+/g, ' ').trim());
  if (entry?.hash !== contentVersion(text) || entry.groups[0]?.[0] !== 1) {
    throw new Error('Tefsir metni ayet dizini ile uyuşmuyor, sure ' + section.index);
  }
  return entry.groups.map(([from, start, end, mealOnly], i, groups) => {
    const to = groups[i + 1] ? groups[i + 1][0] - 1 : section.ayahCount;
    if (![from, start, end, to].every(Number.isInteger) || from > to || to > section.ayahCount ||
        start < (groups[i - 1]?.[2] || 0) || end < start || end > text.length) {
      throw new Error('Geçersiz tefsir aralığı: ' + section.index + ':' + from);
    }
    // Şûrâ 9 için kaynakta yalnızca bir bölüm başlığı var.
    const paragraphs = text.slice(start, end)
      .filter(value => value !== '.' && !value.startsWith(':::'))
      .map(value => value.replace(/\[([^\]]*)\]\{(?:lang|style)=[^}]*\}/g, '$1').trim());
    if (!paragraphs.length && !(section.index === 42 && from === 9 && to === 9)) {
      throw new Error('Eksik tefsir: ' + section.index + ':' + from);
    }
    return { from, to, paragraphs, ...(mealOnly ? { mealOnly: true } : {}) };
  });
}

function buildQuranBooks(directory, currentSections) {
  const read = file => readFileSync(path.join(directory, file), 'utf8');
  const source = {
    key: 'kurancilar-json', url: 'https://github.com/kurancilar/json',
    license: 'MIT', licenseText: read('LICENSE')
  };
  if (currentSections.length !== 114) throw new Error('Kur’an için 114 sure gerekli.');
  const sections = currentSections.map((section, i) => {
    if (section.index !== i + 1) throw new Error('Sure sırası uyuşmuyor.');
    const { verses } = JSON.parse(read('sure/' + section.index + '.json'));
    const tafsir = buildTafsir(section, read('tafseer/elmalili/' + section.index + '.md'));
    return { ...translateSection(section, verses), tafsir };
  });
  if (sections.reduce((sum, section) => sum + section.ayat.length, 0) !== 6236) {
    throw new Error('Kur’an için 6236 ayet gerekli.');
  }
  return {
    sections, translations: TRANSLATIONS, contentVersion: contentVersion(sections), tafsirName: TAFSIR_NAME,
    sources: [
      { ...source, role: 'meal', attribution: 'Mealler: ' + Object.values(TRANSLATIONS).join(', ') },
      { ...source, role: 'tefsir', attribution: 'Tefsir: ' + TAFSIR_NAME }
    ]
  };
}

module.exports = { buildQuranBooks, buildTafsir, buildTesbihat, translateSection };
