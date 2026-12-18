'use strict';

// node scripts/import-library-books.js --dry-run  |  --apply
// Mevcut mushafın sure, sayfa ve cüz bilgilerini ve tesbihatlar koleksiyonunu kullanır.
require('dotenv').config({ quiet: true });
const path = require('node:path');
const { MongoClient } = require('mongodb');
const { buildQuranBooks, buildTesbihat } = require('./library-book-content');

const QURAN = 'kuran-i-kerim';
const MEAL = 'mealli-kuran-i-kerim';
const OLD_TAFSIR = 'elmalili-tefsiri';

async function prepare(db) {
  const [books, sections, prayers] = await Promise.all([
    db.collection('books').find({ slug: { $in: [QURAN, MEAL, 'tesbihat', OLD_TAFSIR] } }).toArray(),
    db.collection('book_sections').find({ book: QURAN }, { projection: { _id: 0, updatedAt: 0, book: 0, tafsir: 0 } })
      .sort({ index: 1 }).toArray(),
    db.collection('tesbihatlar').find({ tur: { $in: ['arapca-uzun', 'uzun'] } }).toArray()
  ]);
  const current = new Map(books.map(book => [book.slug, book]));
  if (current.get(QURAN)?.kind !== 'kuran' || current.get(MEAL)?.contentOf !== QURAN) {
    throw new Error('Kur’an ve Mealli Kur’an kayıtları bulunamadı.');
  }
  const quran = buildQuranBooks(path.join(__dirname, '..', 'json-main'), sections);
  const old = current.get(OLD_TAFSIR);
  if (old) {
    if (old.kind !== 'tefsir' || old.contentVersion !== '2a9e275bcce51db4' || old.sectionCount !== 3633) {
      throw new Error('Ayrı tefsir kitabının sürümü değişmiş. Aktarım durduruldu.');
    }
    console.log('Ayrı Elmalılı kitabı ve 3633 dijital sayfası ayetlere geçişle kaldırılacak.');
  }
  const tesbihat = buildTesbihat(prayers);
  const editions = [QURAN, MEAL].map(slug => {
    const sources = (current.get(slug).sources || []).filter(source => !['meal', 'tefsir'].includes(source.role));
    return {
      slug, kind: 'kuran', sources: [...sources, ...quran.sources], contentVersion: quran.contentVersion,
      translations: quran.translations, tafsirName: quran.tafsirName
    };
  });
  const changes = [
    { book: editions[0], sections: quran.sections },
    { book: editions[1], sections: [] },
    tesbihat
  ];
  for (const { book, sections } of changes) {
    const previous = current.get(book.slug);
    if (previous && previous.kind !== book.kind) throw new Error('Kitap türü uyuşmuyor: ' + book.slug);
    console.log(book.slug, sections.length, 'bölüm', book.contentVersion);
  }
  return { current, changes };
}

async function save(db, session, { current, changes }) {
  const updatedAt = new Date();
  const books = db.collection('books');
  const sections = db.collection('book_sections');
  await session.withTransaction(async () => {
    for (const change of changes) {
      const { book } = change;
      const previous = current.get(book.slug);
      if (previous?.contentVersion === book.contentVersion) continue;
      const filter = { slug: book.slug };
      if (previous) filter.contentVersion = previous.contentVersion;
      const result = await books.updateOne(filter, {
        $set: { ...book, updatedAt }, $setOnInsert: { createdAt: updatedAt },
        ...(book.kind === 'kuran' ? { $unset: { tafsirSlug: '' } } : {})
      }, { session, upsert: !previous });
      if (!result.matchedCount && !result.upsertedCount) throw new Error('Kitap eşzamanlı güncellendi: ' + book.slug);
      if (!change.sections.length) continue;
      const operations = change.sections.map(section => ({
        updateOne: {
          filter: { book: book.slug, index: section.index },
          update: { $set: book.slug === QURAN ? { ayat: section.ayat, tafsir: section.tafsir, updatedAt } : { ...section, updatedAt } },
          upsert: book.slug !== QURAN
        }
      }));
      const written = await sections.bulkWrite(operations, { session });
      if (written.matchedCount + written.upsertedCount !== operations.length) {
        throw new Error('Bölüm sayısı uyuşmuyor: ' + book.slug);
      }
      if (book.kind !== 'kuran' && previous?.sectionCount > change.sections.length) {
        await sections.deleteMany({ book: book.slug, index: { $gt: change.sections.length } }, { session });
      }
    }
    const old = current.get(OLD_TAFSIR);
    if (old) {
      const removed = await books.deleteOne({ _id: old._id, slug: OLD_TAFSIR, contentVersion: old.contentVersion }, { session });
      const pages = await sections.deleteMany({ book: OLD_TAFSIR }, { session });
      if (removed.deletedCount !== 1 || pages.deletedCount !== old.sectionCount) {
        throw new Error('Ayrı tefsir kaydı değişmiş. Aktarım geri alındı.');
      }
    }
  });
}

async function main() {
  const mode = process.argv[2];
  if (!['--dry-run', '--apply'].includes(mode)) throw new Error('--dry-run veya --apply seçin.');
  const client = new MongoClient(process.env.MONGO_URI);
  try {
    await client.connect();
    const db = client.db(process.env.DB_NAME);
    const data = await prepare(db);
    console.log('114 sure, 6236 ayet, üç meal ve beş vakit doğrulandı.');
    if (mode === '--apply') {
      await client.withSession(session => save(db, session, data));
      console.log('Kitaplık aktarımı tamamlandı.');
    }
  } finally {
    await client.close();
  }
}

main().catch(error => {
  console.error('Aktarım başarısız:', error.message);
  process.exitCode = 1;
});
