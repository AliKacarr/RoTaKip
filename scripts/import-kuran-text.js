'use strict';

// Kur'an-ı Kerim'in Arapçasını Türkiye mushaflarının imlâsıyla değiştirir (Kitaplık'taki iki Kur'an kitabı).
//   node scripts/import-kuran-text.js --dry-run   # indirir, doğrular, yazmaz
//   node scripts/import-kuran-text.js --apply     # önce eski metni json-main/ altına yedekler, sonra yazar
// Kaynak: Açık Kuran API (.env ACIKKURAN_API_KEY). Cevaplar json-main/acikkuran/ altında saklanır; yeniden
// indirmek için o klasör silinir. Ardından `node scripts/import-asri-serifler.js` çalıştırılır.
require('dotenv').config({ quiet: true });
const fs = require('node:fs');
const path = require('node:path');
const { MongoClient } = require('mongodb');
const { buildQuranBooks } = require('./library-book-content');
const { applyTurkishSpelling } = require('./kuran-text');

const QURAN = 'kuran-i-kerim';
const MEAL = 'mealli-kuran-i-kerim';
const DATA_DIR = path.join(__dirname, '..', 'json-main');
const CACHE_DIR = path.join(DATA_DIR, 'acikkuran');
// Dakikada en çok 60 istek.
const REQUEST_GAP = 1050;
const SOURCE = {
  key: 'acikkuran', role: 'arapca', name: 'Açık Kuran', url: 'https://acikkuran.com',
  attribution: 'Kur\'an metni: Açık Kuran (acikkuran.com)'
};

async function readSurah(index) {
  const file = path.join(CACHE_DIR, index + '.json');
  if (!fs.existsSync(file)) {
    if (!process.env.ACIKKURAN_API_KEY) throw new Error('.env dosyasında ACIKKURAN_API_KEY yok.');
    const response = await fetch('https://api.acikkuran.com/v1/surahs/' + index, {
      headers: { Authorization: 'Bearer ' + process.env.ACIKKURAN_API_KEY }, signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) throw new Error(`${index}. sure alınamadı (${response.status}). Betiği yeniden çalıştırın; inenler tekrar indirilmez.`);
    const body = await response.text();
    JSON.parse(body);
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(file, body);
    await new Promise(resolve => setTimeout(resolve, REQUEST_GAP));
  }
  return JSON.parse(fs.readFileSync(file, 'utf8')).data;
}

async function readSurahs() {
  const surahs = [];
  for (let index = 1; index <= 114; index++) surahs.push(await readSurah(index));
  return surahs;
}

function backup(sections) {
  const file = path.join(DATA_DIR, `kuran-onceki-metin-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  const data = sections.map(section => ({ index: section.index, ayat: section.ayat.map(({ n, ar }) => ({ n, ar })) }));
  fs.writeFileSync(file, JSON.stringify(data));
  return file;
}

async function save(db, session, books, quran) {
  const updatedAt = new Date();
  await session.withTransaction(async () => {
    for (const book of books) {
      const sources = [SOURCE, ...(book.sources || []).filter(source => source.role !== 'arapca')];
      const result = await db.collection('books').updateOne(
        { slug: book.slug, contentVersion: book.contentVersion },
        { $set: { sources, contentVersion: quran.contentVersion, updatedAt } }, { session }
      );
      if (!result.matchedCount) throw new Error('Kitap eşzamanlı güncellendi: ' + book.slug);
    }
    const written = await db.collection('book_sections').bulkWrite(quran.sections.map(section => ({
      updateOne: { filter: { book: QURAN, index: section.index }, update: { $set: { ayat: section.ayat, updatedAt } } }
    })), { session });
    if (written.matchedCount !== quran.sections.length) throw new Error('Sure sayısı uyuşmuyor.');
  });
}

async function main() {
  const mode = process.argv[2];
  if (!['--dry-run', '--apply'].includes(mode)) throw new Error('--dry-run veya --apply seçin.');
  const surahs = await readSurahs();
  const client = new MongoClient(process.env.MONGO_URI);
  try {
    await client.connect();
    const db = client.db(process.env.DB_NAME);
    const [books, sections] = await Promise.all([
      db.collection('books').find({ slug: { $in: [QURAN, MEAL] } }).toArray(),
      db.collection('book_sections').find({ book: QURAN }, { projection: { _id: 0, updatedAt: 0, book: 0, tafsir: 0 } })
        .sort({ index: 1 }).toArray()
    ]);
    if (books.length !== 2) throw new Error('Kur’an ve Mealli Kur’an kayıtları bulunamadı.');
    const quran = buildQuranBooks(DATA_DIR, applyTurkishSpelling(sections, surahs));
    const changed = quran.sections.reduce((sum, section, i) =>
      sum + section.ayat.filter((ayah, j) => ayah.ar !== sections[i].ayat[j].ar).length, 0);
    console.log(`114 sure, 6236 ayet doğrulandı; ${changed} ayetin yazımı değişecek (${quran.contentVersion}).`);
    if (mode === '--apply' && changed) {
      console.log('Önceki metin yedeklendi: ' + backup(sections));
      await client.withSession(session => save(db, session, books, quran));
      console.log('Kur’an metni güncellendi.');
    }
  } finally {
    await client.close();
  }
}

main().catch(error => {
  console.error('Aktarım başarısız:', error.message);
  process.exitCode = 1;
});
