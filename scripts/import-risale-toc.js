'use strict';

// node scripts/import-risale-toc.js [--apply] [sozler mektubat …]
// Risale fihristlerini sayfa başlıklarından (scripts/risale-toc.js) ve
// scripts/data/risale-toc-edits.json'daki elle doğrulanmış düzeltmelerden kademeli olarak yeniden kurar.
// scripts/data/risale-toc/<slug>.json varsa o kitabın fihristi doğrudan bu dosyadan gelir
// (başlık yapısı erisale.com'un menüsü, yazım kitabın kendi metni; satır: [kademe, ad, sayfa, blok?]).
// --apply olmadan yalnızca okur ve özet basar. İlk yazımda eski fihrist `risaleTocBase` alanına
// saklanır; sonraki çalıştırmalar hep o tabandan kurar, böylece tekrar çalıştırmak güvenlidir.
// Geri almak için: { $set: { toc: risaleTocBase }, $unset: { risaleTocBase: '' } }.
require('dotenv').config({ quiet: true });
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { MongoClient } = require('mongodb');
const { buildRisaleToc, readTocRows } = require('./risale-toc');
const EDITS = require('./data/risale-toc-edits.json');

const TOC_DIR = path.join(__dirname, 'data', 'risale-toc');

function readTocFile(slug) {
  const file = path.join(TOC_DIR, `${slug}.json`);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
}

// Telefona indirilmiş kitap, fihristi de içeren paketi ancak `contentVersion` değişince yeniler.
function nextVersion(book, toc) {
  return createHash('sha256').update('risale-toc-v1:' + book.contentVersion + JSON.stringify(toc)).digest('hex').slice(0, 16);
}

async function prepare(db, slugs) {
  const filter = { kind: 'risale', ...(slugs.length ? { slug: { $in: slugs } } : {}) };
  const books = await db.collection('books')
    .find(filter, { projection: { slug: 1, contentVersion: 1, toc: 1, risaleTocBase: 1 } }).toArray();
  const changes = [];
  for (const book of books) {
    const base = book.risaleTocBase || book.toc || [];
    const pages = await db.collection('book_sections')
      .find({ book: book.slug }, { projection: { _id: 0, index: 1, blocks: 1 } }).sort({ index: 1 }).toArray();
    const heads = [];
    for (const page of pages) {
      (page.blocks || []).forEach((block, index) => {
        if (block?.t === 'h' && typeof block.text === 'string' && block.text.trim()) {
          heads.push({ page: page.index, block: index, text: block.text });
        }
      });
    }
    const rows = readTocFile(book.slug);
    const toc = rows ? readTocRows(rows, pages) : buildRisaleToc(base, heads, EDITS[book.slug]);
    const levels = {};
    for (const entry of toc) levels[entry.level] = (levels[entry.level] || 0) + 1;
    const same = JSON.stringify(toc) === JSON.stringify(book.toc || []);
    console.log(book.slug.padEnd(28), String(base.length).padStart(4), '→', String(toc.length).padStart(4),
      JSON.stringify(levels), same ? '(değişiklik yok)' : '');
    if (!same) changes.push({ book, base, toc });
  }
  return changes;
}

async function apply(db, changes) {
  const updatedAt = new Date();
  for (const { book, base, toc } of changes) {
    const result = await db.collection('books').updateOne(
      { _id: book._id, slug: book.slug, kind: 'risale', contentVersion: book.contentVersion, toc: book.toc },
      { $set: { toc, risaleTocBase: base, contentVersion: nextVersion(book, toc), updatedAt } }
    );
    if (result.matchedCount !== 1) throw new Error('Kitap eşzamanlı değişti: ' + book.slug);
    console.log('Fihrist kaydedildi:', book.slug);
  }
}

async function run(args) {
  const write = args.includes('--apply');
  const slugs = args.filter(arg => arg !== '--apply');
  const client = await MongoClient.connect(process.env.MONGO_URI);
  try {
    const db = client.db(process.env.DB_NAME);
    const changes = await prepare(db, slugs);
    if (!write) {
      console.log(`\n${changes.length} kitap değişecek. Yazmak için --apply ekleyin.`);
      return;
    }
    await apply(db, changes);
  } finally {
    await client.close();
  }
}

if (require.main === module) {
  run(process.argv.slice(2)).catch(error => {
    console.error('Aktarım durdu:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { prepare, apply };
