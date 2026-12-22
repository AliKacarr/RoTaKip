'use strict';

// node scripts/import-risale-layout.js --apply [sozler]
// Tüm kitaplar yazmadan önce denetlenir. Her kitabın sayfaları ve sürümü birlikte güncellenir.
const { run } = require('./preview-risale-layout');

async function applyBook(db, session, { book, base, version, changes }) {
  if (!changes.length && book.contentVersion === version) return;
  const updatedAt = new Date();
  await session.withTransaction(async () => {
    const result = await db.collection('books').updateOne({
      _id: book._id, slug: book.slug, kind: 'risale', contentVersion: book.contentVersion
    }, {
      $set: { contentVersion: version, risaleLayoutBaseVersion: base, updatedAt }
    }, { session });
    if (result.matchedCount !== 1) throw new Error('Kitap sürümü değişti: ' + book.slug);
    if (!changes.length) return;
    const operations = changes.map(({ page, layout }) => ({
      updateOne: {
        filter: {
          _id: page._id, book: book.slug, index: page.index, blocks: page.blocks,
          updatedAt: page.updatedAt ?? { $exists: false }
        },
        update: layout ? { $set: { risaleLayout: layout, updatedAt } }
          : { $unset: { risaleLayout: '' }, $set: { updatedAt } }
      }
    }));
    const written = await db.collection('book_sections').bulkWrite(operations, { session });
    if (written.matchedCount !== changes.length) throw new Error('Sayfa değişti, kitap geri alındı: ' + book.slug);
  });
  console.log('Düzen kaydedildi:', book.slug, version);
}

if (require.main === module) {
  if (process.argv[2] !== '--apply') {
    console.error('Yazmak için --apply gerekir. Önizleme için node scripts/preview-risale-layout.js kullanın.');
    process.exitCode = 1;
  } else {
    run(process.argv.slice(3), applyBook).catch(error => {
      console.error('Aktarım durdu:', error.message);
      process.exitCode = 1;
    });
  }
}

module.exports = { applyBook };
