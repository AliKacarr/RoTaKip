'use strict';

// Salt okunur önizleme. Bu dosya yalnızca find kullanır.
const { createHash } = require('node:crypto');
const path = require('node:path');
const { MongoClient } = require('mongodb');
const { BOOKS, readChapters } = require('./risale-markdown');
const { buildLayout } = require('./risale-layout');

const ROOT = path.resolve(__dirname, '../Risale-i-Nur/obsidian-markdown');

function prepareBook(book, pages, chapters) {
  if (book.kind !== 'risale' || book.unit !== 'sayfa' || !book.contentVersion ||
      !book.sources?.some(source => source.key === 'rnk') || !BOOKS.includes(book.slug)) {
    throw new Error('RNK künyesi doğrulanamadı: ' + book.slug);
  }
  if (!pages.length || pages.length !== book.pageCount || pages.length !== book.lastPage - book.firstPage + 1 ||
    pages.some((page, i) => page.book !== book.slug || page.index !== book.firstPage + i ||
      !Array.isArray(page.blocks) || page.blocks.some(block => typeof block.text !== 'string'))) {
    throw new Error('RNK sayfa sırası veya metni geçersiz: ' + book.slug);
  }
  const { layouts, stats, review, noteParagraphs } = buildLayout(pages, chapters);
  if (!layouts.size || !stats.matched) throw new Error('Düzen eşleşmedi: ' + book.slug);
  const base = book.risaleLayoutBaseVersion || book.contentVersion;
  const hash = createHash('sha256').update('risale-layout-v1:' + base);
  const changes = [];
  for (const page of pages) {
    const layout = layouts.get(page.index);
    hash.update(JSON.stringify([page.index, page.blocks, layout]));
    if (JSON.stringify(page.risaleLayout) === JSON.stringify(layout)) continue;
    if (page.risaleLayout && !book.risaleLayoutBaseVersion) {
      throw new Error('Bilinmeyen düzen sürümü: ' + book.slug);
    }
    changes.push({ page, layout });
  }
  return { book, base, version: hash.digest('hex').slice(0, 16), changes, stats, review, noteParagraphs };
}

async function preview(db, slugs) {
  const books = await db.collection('books').find({ kind: 'risale', slug: { $in: slugs } }).toArray();
  const pages = await db.collection('book_sections').find({ book: { $in: slugs } }, {
    projection: { book: 1, index: 1, blocks: 1, risaleLayout: 1, updatedAt: 1 }
  }).sort({ book: 1, index: 1 }).toArray();
  const plans = [];
  for (const slug of slugs) {
    const book = books.find(item => item.slug === slug);
    if (!book) throw new Error('Kitap bulunamadı: ' + slug);
    const plan = prepareBook(book, pages.filter(page => page.book === slug), readChapters(ROOT, slug));
    plans.push(plan);
    console.log(slug, plan.stats.matched + '/' + plan.stats.notes, 'hâşiye,', plan.changes.length, 'sayfa değişikliği');
    for (const item of plan.review) console.log('  İncele:', item.file, item.id, item.reason);
  }
  const totals = plans.reduce((sum, plan) => {
    for (const [key, count] of Object.entries(plan.stats)) sum[key] = (sum[key] || 0) + count;
    sum.pages += plan.changes.length;
    return sum;
  }, { pages: 0 });
  console.log('Toplam:', totals);
  return plans;
}

async function run(args, save) {
  const [slug] = args;
  if (args.length > 1 || (args.length && !BOOKS.includes(slug))) {
    throw new Error('İsteğe bağlı tek bir kitap kimliği girin. Örnek: sozler');
  }
  require('dotenv').config({ quiet: true });
  if (!process.env.MONGO_URI || !process.env.DB_NAME) throw new Error('Veritabanı ayarları eksik.');
  const client = new MongoClient(process.env.MONGO_URI);
  try {
    await client.connect();
    const db = client.db(process.env.DB_NAME);
    const plans = await preview(db, slug ? [slug] : BOOKS);
    if (!save) console.log('Önizleme tamamlandı. Veritabanına yazılmadı.');
    else for (const plan of plans) await client.withSession(session => save(db, session, plan));
    return plans;
  } finally {
    await client.close();
  }
}

if (require.main === module) {
  run(process.argv.slice(2)).catch(error => {
    console.error('Önizleme başarısız:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { prepareBook, preview, run };
