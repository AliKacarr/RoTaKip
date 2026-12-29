'use strict';

// node scripts/import-mealli-cevsen.js --dry-run  |  --apply
// Kitaplık'a "Mealli Cevşen-i Kebîr" kaydını ekler. Metin kopyalanmaz: kitap, Cevşen-i Kebîr'in bölümlerini
// kullanır (`contentOf`), yalnız "Okunuş ve meal" görünümüyle açılır. Yeniden çalıştırmak kaydı günceller.
require('dotenv').config({ quiet: true });
const { MongoClient } = require('mongodb');

const CEVSEN = 'cevsen-i-kebir';
const MEALLI = 'mealli-cevsen-i-kebir';
const SHARED_FIELDS = ['kind', 'collection', 'unit', 'firstPage', 'lastPage', 'sectionCount', 'sources', 'contentVersion'];

async function main() {
  const mode = process.argv[2];
  if (!['--dry-run', '--apply'].includes(mode)) throw new Error('--dry-run veya --apply seçin.');
  const client = new MongoClient(process.env.MONGO_URI);
  try {
    await client.connect();
    const db = client.db(process.env.DB_NAME);
    const books = db.collection('books');
    const [base, current, sections] = await Promise.all([
      books.findOne({ slug: CEVSEN }),
      books.findOne({ slug: MEALLI }),
      db.collection('book_sections').find({ book: CEVSEN }, { projection: { index: 1, blocks: 1 } }).toArray()
    ]);
    if (base?.kind !== 'cevsen' || !base.contentVersion) throw new Error('Cevşen-i Kebîr kaydı bulunamadı.');
    if (current && current.contentOf !== CEVSEN) throw new Error('Aynı adreste başka bir kitap var: ' + MEALLI);
    if (sections.length !== base.sectionCount) throw new Error('Cevşen-i Kebîr bölümleri eksik.');
    const blocks = sections.flatMap(section => section.blocks || []);
    const incomplete = blocks.filter(block => !block.arabic || !block.transliteration || !block.translation).length;
    if (!blocks.length || incomplete) throw new Error(`${incomplete} satırın okunuşu ya da meali eksik.`);

    const book = { slug: MEALLI, title: 'Mealli Cevşen-i Kebîr', contentOf: CEVSEN, defaultView: 'meal', order: 2 };
    for (const field of SHARED_FIELDS) if (base[field] !== undefined) book[field] = base[field];
    console.log(`${sections.length} bâb, ${blocks.length} satır: hepsinin okunuşu ve meali var.`);
    console.log(current ? 'Güncellenecek kayıt:' : 'Eklenecek kayıt:', book);
    if (mode === '--dry-run') return;

    const updatedAt = new Date();
    await books.updateOne({ slug: MEALLI }, { $set: { ...book, updatedAt }, $setOnInsert: { createdAt: updatedAt } }, { upsert: true });
    console.log('Mealli Cevşen-i Kebîr eklendi. Kitaplık listesi en geç 5 dakikada yenilenir.');
  } finally {
    await client.close();
  }
}

main().catch(error => {
  console.error('Aktarım başarısız:', error.message);
  process.exitCode = 1;
});
