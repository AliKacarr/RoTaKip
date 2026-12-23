'use strict';

// node scripts/import-risale-ibare.js --dry-run [--report <dosya>]  |  --apply
// Risale-i Nur'daki Arapça ibareler: Kur'an'dan alıntılar Kitaplık'taki Kur'an metninde bulunur ve
// varsayılan meal ile gösterilir; diğerleri scripts/data/risale-ibareler.txt dosyasındaki onaylı maddelerden gelir.
// Okuyucu aynı eşleştirmeyi (src/client/features/articles/book-ibare.js) kullanır.
const { createHash } = require('node:crypto');
const { readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { MongoClient } = require('mongodb');
const { BOOKS_COLLECTION, GLOSSARIES_COLLECTION, SECTIONS_COLLECTION } = require('../src/server/modules/books/book.service');

const ID = 'risale-ibare';
const QURAN = 'kuran-i-kerim';
const DATA_FILE = path.join(__dirname, 'data', 'risale-ibareler.txt');
const STATES = new Set(['onay', 'taslak']);
// Kur'an'da arama: aday konumlar ilk altı harften bulunur.
const GRAM = 6;
// Ayetin tamamı en az iki kelimeyle tanınır. Ayetin bir kısmı Kur'an'da tek yerde geçmeli, en az üç kelime ve
// on bir harf olmalı (اِنَّمَا الْمُؤْمِنُونَ اِخْوَةٌ). Önünde eşleşmeyen Arapça kelime varsa parça daha uzun bir
// cümlenin içindedir; tesadüfi kesitler sayılmasın diye (selâmdaki "اللّٰهِ وَ بَرَكَاتُهُ") on altı harf aranır.
const FULL_MIN = { words: 2, letters: 8 };
const PART_MIN = { words: 3, letters: 11, inside: 16 };
// Mushafta bitişik yazılan "وَ" ve "فَ" Risale'deki alıntıda bulunmayabilir (وَعَسٰٓى → عَسٰٓى).
const ATTACHED = new Set(['و', 'ف']);
const BESMELE = 'بسم لله لرحمن لرحيم';

function loadMatcher() {
  const window = {};
  const file = path.join(__dirname, '..', 'src', 'client', 'features', 'articles', 'book-ibare.js');
  vm.runInNewContext(readFileSync(file, 'utf8'), { window });
  return window.RoTaKipBookIbare;
}

const ibare = loadMatcher();

// Satır: durum|Arapça ibare (Risale'deki yazımıyla)|Türkçe anlamı|kaynak (isteğe bağlı)
function parseEntries(text) {
  const entries = [];
  const seen = new Set();
  for (const [index, line] of text.replace(/\r\n/g, '\n').split('\n').entries()) {
    if (!line.trim() || line.startsWith('#')) continue;
    const [state, arabic, meaning, source, extra] = line.split('|').map(value => value?.trim());
    const where = `${index + 1}. satır`;
    if (extra !== undefined || !STATES.has(state) || !arabic || !meaning) throw new Error('Geçersiz madde: ' + where);
    if (/[\p{Script=Latin}0-9]/u.test(arabic)) throw new Error('Arapça ibarede Latin harf var: ' + where);
    const key = ibare.keyOf(arabic);
    if (!key || ibare.runs(arabic).length !== 1) throw new Error('Arapça ibare okunamadı: ' + where);
    if (seen.has(key)) throw new Error('Yinelenen ibare: ' + where);
    seen.add(key);
    entries.push({ key, text: arabic, meaning, ...(source && { source }), approved: state === 'onay' });
  }
  return entries;
}

// Bütün sureler tek bir iskelet dizisinde, sure aralarında "|" ile (alıntı iki sureye taşmaz).
function buildQuran(sections) {
  let stream = '';
  const wordStarts = [];
  const wordEnds = new Set();
  const ayahStarts = new Set();
  const ayahEnds = new Set();
  const ayahAt = [];
  const meals = new Map();
  const sures = new Map();
  for (const section of sections) {
    stream += '|';
    sures.set(section.index, section.title);
    const ayat = section.ayat || [];
    for (const ayah of ayat) {
      let list = ibare.words(ayah.ar).map(word => word.key);
      // Kitaplık'ta surelerin ilk ayeti besmeleyi de taşır (yalnız görünüşte ayrılır).
      if (ayah.n === 1 && section.index !== 1 && list.slice(0, 4).join(' ') === BESMELE) list = list.slice(4);
      if (!list.length) throw new Error(`Ayet okunamadı: ${section.index}:${ayah.n}`);
      ayahAt.push([stream.length, section.index, ayah.n]);
      ayahStarts.add(stream.length);
      for (const key of list) {
        wordStarts.push(stream.length);
        stream += key;
        wordEnds.add(stream.length);
      }
      ayahEnds.add(stream.length);
      meals.set(`${section.index}:${ayah.n}`, mealOf(section, ayah));
    }
  }
  const grams = new Map();
  const starts = wordStarts.flatMap(at => ATTACHED.has(stream[at]) && !wordEnds.has(at + 1) ? [at, at + 1] : [at]);
  for (const at of starts) {
    const gram = stream.slice(at, at + GRAM);
    if (gram.length < GRAM || gram.includes('|')) continue;
    if (!grams.has(gram)) grams.set(gram, []);
    grams.get(gram).push(at);
  }
  return { stream, wordEnds, ayahStarts, ayahEnds, ayahAt, grams, meals, sures };
}

// Diyanet Vakfı meali bazı ayetleri birlikte çevirir: ortak meal aralığıyla birlikte gösterilir.
function mealOf(section, ayah) {
  const first = ayah.mealFrom ? section.ayat[ayah.mealFrom - 1] : ayah;
  const text = first?.meal?.trim();
  if (!text) throw new Error(`Eksik meal: ${section.index}:${ayah.n}`);
  return first.mealTo ? `(${first.n}-${first.mealTo}) ${text}` : text;
}

function ayahOf(quran, at) {
  const { ayahAt } = quran;
  let low = 0;
  let high = ayahAt.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (ayahAt[middle][0] <= at) low = middle;
    else high = middle - 1;
  }
  return ayahAt[low];
}

// `i`. kelimeden başlayan en uzun Kur'an alıntısı. Dönüş: { end, ref, partial } | { end, ambiguous } | null.
// `inside`: önceki kelime de Arapça ama hiçbir ibareye girmedi.
function matchQuran(list, i, quran, inside = false) {
  let head = '';
  for (let j = i; j < list.length && head.length < GRAM; j++) head += list[j].key;
  const candidates = quran.grams.get(head.slice(0, GRAM));
  if (!candidates) return null;
  let best = null;
  for (const at of candidates) {
    let key = '';
    let end = -1;
    for (let j = i; j < list.length && j < i + ibare.MAX_WORDS; j++) {
      key += list[j].key;
      if (!quran.stream.startsWith(key, at)) break;
      if (quran.wordEnds.has(at + key.length)) end = j;
    }
    if (end < 0) continue;
    if (!best || end > best.end) best = { end, places: [at] };
    else if (end === best.end) best.places.push(at);
  }
  if (!best) return null;
  const words = best.end - i + 1;
  const letters = list.slice(i, best.end + 1).reduce((sum, word) => sum + word.key.length, 0);
  const full = best.places.find(at => quran.ayahStarts.has(at) && quran.ayahEnds.has(at + letters));
  let at = full;
  if (full === undefined) {
    if (words < PART_MIN.words || letters < (inside ? PART_MIN.inside : PART_MIN.letters)) return null;
    if (best.places.length > 1) return { end: best.end, ambiguous: true };
    at = best.places[0];
  } else if (words < FULL_MIN.words || letters < FULL_MIN.letters) return null;
  const [, sure, from] = ayahOf(quran, at);
  const [, , to] = ayahOf(quran, at + letters - 1);
  return { end: best.end, ref: [sure, from, to], partial: full === undefined };
}

function cleanText(text) {
  return text.replace(/\s+/g, ' ').trim();
}

// Risale bloklarındaki her Arapça parça: önce en uzun elle yazılmış madde, eşit ya da daha uzun
// Kur'an alıntısı yoksa; kalan kelimeler rapora "eşleşmeyen" olarak girer.
function analyze(pages, quran, manual) {
  const manualIndex = ibare.createIndex(manual);
  const found = new Map();
  const unmatched = new Map();
  const stats = { words: 0, quran: 0, manual: 0, draft: 0, ambiguous: 0 };
  const record = (list, i, quote) => {
    const words = list.slice(i, quote.end + 1);
    const key = words.map(word => word.key).join('');
    const item = found.get(key) || { key, ref: quote.ref, ...(quote.partial && { partial: true }), count: 0 };
    item.count++;
    found.set(key, item);
    return words.length;
  };
  for (const page of pages) {
    for (const block of page.blocks || []) {
      if (typeof block.text !== 'string') continue;
      for (const list of ibare.runs(block.text)) {
        stats.words += list.length;
        let open = -1;
        const close = i => {
          if (open >= 0 && i - open >= 2) {
            const words = list.slice(open, i);
            const key = words.map(word => word.key).join('');
            const item = unmatched.get(key) || {
              count: 0, text: cleanText(block.text.slice(words[0].start, words.at(-1).end)), where: `${page.title} s. ${page.index}`
            };
            item.count++;
            unmatched.set(key, item);
          }
          open = -1;
        };
        for (let i = 0; i < list.length;) {
          const own = ibare.longest(list, i, manualIndex);
          const quote = matchQuran(list, i, quran, open >= 0);
          if (own && (!quote?.ref || own.end >= quote.end)) {
            close(i);
            stats[own.entry.approved ? 'manual' : 'draft'] += own.end - i + 1;
            own.entry.used = (own.entry.used || 0) + 1;
            // Taslak pakete girmez: altındaki ayet alıntısı pakette kalsın.
            if (!own.entry.approved && quote?.ref) record(list, i, quote);
            i = own.end + 1;
          } else if (quote?.ref) {
            close(i);
            stats.quran += record(list, i, quote);
            i = quote.end + 1;
          } else {
            if (quote?.ambiguous) stats.ambiguous++;
            if (open < 0) open = i;
            i++;
          }
        }
        close(list.length);
      }
    }
  }
  return { found: [...found.values()], unmatched, stats };
}

function buildPassages({ quran, quranVersion, manual, found }) {
  const approved = manual.filter(entry => entry.approved);
  const keys = new Set(approved.map(entry => entry.key));
  const quotes = found.filter(item => !keys.has(item.key)).sort((a, b) => a.key.localeCompare(b.key));
  const ayat = {};
  const sures = {};
  for (const { ref: [sure, from, to] } of quotes) {
    sures[sure] = quran.sures.get(sure);
    for (let n = from; n <= to; n++) ayat[`${sure}:${n}`] = quran.meals.get(`${sure}:${n}`);
  }
  const entries = [
    ...quotes.map(({ key, ref, partial }) => ({ key, ref, ...(partial && { partial }) })),
    ...approved.map(({ key, meaning, source }) => ({ key, meaning, ...(source && { source }) }))
  ];
  const source = {
    quran: 'Kur’an-ı Kerim: Kitaplık’taki metin ve Diyanet Vakfı meali',
    quranVersion,
    notice: 'Ayet alıntıları Kur’an metniyle harf harf karşılaştırılarak bulundu. Ayetin bir kısmı alıntılandığında ayetin tamamının meali gösterilir. Diğer ibarelerin açıklamalarını RoTaKip hazırladı.'
  };
  const contentVersion = createHash('sha256').update(JSON.stringify({ source, entries, ayat, sures })).digest('hex').slice(0, 16);
  return { _id: ID, contentVersion, source, entries, ayat, sures };
}

async function loadTexts(db) {
  const books = await db.collection(BOOKS_COLLECTION)
    .find({ kind: 'risale' }, { projection: { _id: 0, slug: 1, title: 1, order: 1 } }).sort({ order: 1 }).toArray();
  const quranBook = await db.collection(BOOKS_COLLECTION).findOne({ slug: QURAN }, { projection: { contentVersion: 1 } });
  if (!books.length || !quranBook?.contentVersion) throw new Error('Risale veya Kur’an kitapları bulunamadı.');
  const sections = db.collection(SECTIONS_COLLECTION);
  const quranSections = await sections.find({ book: QURAN }, { projection: { _id: 0, index: 1, title: 1, ayat: 1 } })
    .sort({ index: 1 }).toArray();
  if (quranSections.length !== 114) throw new Error('Kur’an sureleri eksik.');
  const titles = new Map(books.map(book => [book.slug, book.title]));
  const pages = await sections.find({ book: { $in: books.map(book => book.slug) } }, { projection: { _id: 0, book: 1, index: 1, blocks: 1 } })
    .sort({ book: 1, index: 1 }).toArray();
  for (const page of pages) page.title = titles.get(page.book);
  return { pages, quranSections, quranVersion: quranBook.contentVersion };
}

function writeReport(file, unmatched) {
  const rows = [...unmatched.values()].sort((a, b) => b.count - a.count || a.text.localeCompare(b.text));
  const lines = [
    '# Risale-i Nur: anlamı henüz olmayan Arapça ibareler (çok geçenden aza)',
    '# sayı|ibare|ilk geçtiği yer',
    ...rows.map(row => `${row.count}|${row.text}|${row.where}`)
  ];
  writeFileSync(file, lines.join('\n') + '\n');
}

async function main() {
  const args = process.argv.slice(2);
  const mode = args[0];
  if (!['--dry-run', '--apply'].includes(mode)) throw new Error('--dry-run veya --apply seçin.');
  const reportAt = args.indexOf('--report');
  const report = reportAt > 0 ? args[reportAt + 1] : null;
  if (reportAt > 0 && !report) throw new Error('--report için dosya adı verin.');
  const manual = parseEntries(readFileSync(DATA_FILE, 'utf8'));
  require('dotenv').config({ quiet: true });
  if (!process.env.DB_NAME || !process.env.MONGO_URI) throw new Error('Veritabanı ayarları eksik.');
  const client = new MongoClient(process.env.MONGO_URI);
  try {
    await client.connect();
    const db = client.db(process.env.DB_NAME);
    const { pages, quranSections, quranVersion } = await loadTexts(db);
    const quran = buildQuran(quranSections);
    const { found, unmatched, stats } = analyze(pages, quran, manual);
    const passages = buildPassages({ quran, quranVersion, manual, found });
    const percent = value => (value / stats.words * 100).toFixed(1) + '%';
    const unused = manual.filter(entry => !entry.used);
    console.log(`Arapça kelime: ${stats.words}`);
    console.log(`Kur’an alıntısı: ${percent(stats.quran)} · ${found.length} farklı ibare (${found.filter(item => item.partial).length} ayet parçası), ${Object.keys(passages.ayat).length} ayet`);
    console.log(`Elle yazılan: ${percent(stats.manual)} onaylı (${manual.filter(entry => entry.approved).length} madde) · ${percent(stats.draft)} taslak (${manual.filter(entry => !entry.approved).length} madde, pakete girmez)`);
    console.log(`Kur’an’da birden çok yerde geçen ayet parçası (madde gerekir): ${stats.ambiguous}`);
    console.log(`Eşleşmeyen: ${unmatched.size} farklı ibare`);
    if (unused.length) console.log('Metinde bulunamayan maddeler:', unused.map(entry => entry.text).join(' · '));
    console.log(`Paket: ${passages.entries.length} madde, ${(Buffer.byteLength(JSON.stringify(passages)) / 1024).toFixed(0)} KB, sürüm ${passages.contentVersion}`);
    if (report) {
      writeReport(report, unmatched);
      console.log('Rapor yazıldı:', report);
    }
    if (mode !== '--apply') return;
    const collection = db.collection(GLOSSARIES_COLLECTION);
    const current = await collection.findOne({ _id: ID }, { projection: { contentVersion: 1 } });
    if (current?.contentVersion === passages.contentVersion) return console.log('İbare paketi zaten güncel.');
    const document = { ...passages, updatedAt: new Date() };
    if (!current) {
      await collection.insertOne(document);
    } else if (!current.contentVersion || !(await collection.replaceOne(current, document)).matchedCount) {
      throw new Error('İbare paketinin sürümü farklı veya eksik. Aktarım durduruldu.');
    }
    console.log('Arapça ibare paketi kaydedildi.');
  } finally {
    await client.close();
  }
}

if (require.main === module) main().catch(error => {
  console.error('İbareler aktarılamadı:', error.message);
  process.exitCode = 1;
});

module.exports = { analyze, buildPassages, buildQuran, loadTexts, matchQuran, parseEntries };
