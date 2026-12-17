'use strict';

// Kitaplık kitaplarını `scripts/data/books/` altındaki ham kaynaklardan (önce
// `node scripts/fetch-book-sources.js` ile indirilir) MongoDB'ye yazar.
//
//   node scripts/import-books.js kuran              # Kur'an-ı Kerim + Mealli Kur'an-ı Kerim
//   node scripts/import-books.js risale             # Risale-i Nur'un 15 kitabı (+ içindekiler raporu)
//   node scripts/import-books.js kuran --dry-run    # yalnız denetler ve rapor verir, veritabanına yazmaz
//   node scripts/import-books.js kuran --force      # içerik değişmemiş olsa da yeniden yazar
//
// Gerekli ortam değişkenleri: MONGO_URI, DB_NAME (.env).
//
// Koleksiyonlar:
//   books          kitap başına bir belge (künye, içindekiler, kaynak/lisans, `contentVersion`)
//   book_sections  okuma birimi başına bir belge ({ book, index } tekil); Kur'an'da sure, Risale'de RNK sayfası
// `contentVersion`, kitabın ve bölümlerinin içeriğinden üretilen özettir: değişmeyen kitap yeniden
// yazılmaz; mobildeki indirilmiş paketlerin güncelliği de buna bakılarak anlaşılır. Bölümler önce, kitap
// belgesi en son yazılır; böylece okuyanlar yeni sürümü bölümleri hazır olmadan görmez.

require('dotenv').config();

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');

const { buildKuranDocuments } = require('../src/server/modules/books/kuran-content');
const { buildRisaleDocuments } = require('../src/server/modules/books/risale-content');

const DATA_DIR = path.join(__dirname, 'data', 'books');
const SURA_NAMES_FILE = path.join(__dirname, '..', 'public', 'kuran-videolari.json');
const BOOKS = 'books';
const SECTIONS = 'book_sections';

function readSource(name) {
  const file = path.join(DATA_DIR, name);
  if (!fs.existsSync(file)) {
    throw new Error(`${path.relative(process.cwd(), file)} yok. Önce: node scripts/fetch-book-sources.js`);
  }
  return fs.readFileSync(file, 'utf8');
}

// Sitenin geri kalanıyla aynı Türkçe sure adları (Tefekkür › Kur'an-ı Kerim listesi).
function readSuraNames() {
  try {
    const items = JSON.parse(fs.readFileSync(SURA_NAMES_FILE, 'utf8'))?.listeler?.sure?.items || [];
    const names = [];
    for (const item of items) names[item.no - 1] = item.baslik;
    return names.filter(Boolean).length === 114 ? names : [];
  } catch (_error) {
    return [];
  }
}

function buildKuran() {
  const tanzilText = readSource('kuran-tanzil-uthmani.txt');
  const tanzilVersion = tanzilText.match(/Tanzil Quran Text \(([^)]+)\)/)?.[1] || null;
  const mealSource = JSON.parse(readSource('kuran-meal-elmalili-1938.json'));
  return buildKuranDocuments({
    tanzilText,
    metadataXml: readSource('kuran-tanzil-metadata.xml'),
    mealPages: mealSource.pages,
    suraNames: readSuraNames(),
    sources: {
      tanzil: {
        key: 'tanzil',
        role: 'arapca',
        name: 'Tanzil Projesi',
        url: 'https://tanzil.net',
        version: tanzilVersion,
        license: 'CC BY 3.0 — metin değiştirilmeden kullanılır',
        attribution: "Kur'an metni: Tanzil Projesi (tanzil.net)"
      },
      meal: {
        key: 'elmalili-1938',
        role: 'meal',
        name: 'Vikikaynak',
        url: mealSource.source,
        translator: mealSource.translator,
        license: 'Kamu malı',
        attribution: "Meal: Elmalılı Muhammed Hamdi Yazır (1938), Vikikaynak",
        fetchedAt: mealSource.fetchedAt
      }
    }
  });
}

// İçindekiler gözden geçirilsin diye Markdown rapor (veritabanına yazılmaz).
function writeRisaleReport(report) {
  const lines = ['# Risale-i Nur — içindekiler ve blok raporu', '',
    'Kaynak: RNK Neşriyat (Hugging Face), ses kliplerinin bölüm adları. Sayfa numaraları RNK baskısınındır.', ''];
  for (const book of report) {
    lines.push(`## ${book.title} (s. ${book.firstPage}–${book.lastPage})`, '');
    lines.push(`Sayfa içinde bulunan başlık: ${book.headings} · ayrı Arapça blok: ${book.arabicBlocks} · metinde bulunan içindekiler girdisi: ${book.anchored}/${book.toc.length}`, '');
    lines.push('(✓: başlık metinde bulundu ve sayfası ona göre düzeltildi)', '');
    if (!book.toc.length) lines.push('_Bölüm yapısı yok; sayfa sırasıyla okunur._');
    for (const item of book.toc) {
      lines.push(`${item.level === 1 ? '-' : '  -'} ${item.title} — s. ${item.page}${item.block === undefined ? '' : ' ✓'}`);
    }
    lines.push('');
  }
  const file = path.join(DATA_DIR, 'risale-icindekiler-raporu.md');
  fs.writeFileSync(file, lines.join('\n'));
  console.log(`  rapor: ${path.relative(process.cwd(), file)}`);
}

function buildRisale() {
  const pagesSource = JSON.parse(readSource('risale-rnk-pages.json'));
  const clipsSource = JSON.parse(readSource('risale-rnk-clips.json'));
  const built = buildRisaleDocuments({
    pagesSource,
    clipsSource,
    source: {
      key: 'rnk',
      role: 'metin',
      name: 'RNK Neşriyat',
      url: 'https://rnk.com.tr',
      dataset: pagesSource.source,
      license: 'RNK Neşriyat yazılı izniyle; atıf şartıyla, yalnızca ticari olmayan kullanım',
      attribution: pagesSource.attribution || 'Risale-i Nur — RNK Neşriyat, izinle'
    }
  });
  writeRisaleReport(built.report);
  return built;
}

const BUILDERS = { kuran: buildKuran, risale: buildRisale };

function contentVersion(book, sections) {
  const hash = crypto.createHash('sha256');
  hash.update(JSON.stringify(book));
  for (const section of sections) hash.update(JSON.stringify(section));
  return hash.digest('hex').slice(0, 16);
}

function summarize({ books, sections }) {
  const bytes = sections.reduce((sum, section) => sum + Buffer.byteLength(JSON.stringify(section)), 0);
  for (const book of books) {
    const own = book.contentOf ? `→ ${book.contentOf} bölümleri` : `${sections.filter(s => s.book === book.slug).length} bölüm`;
    console.log(`  ${book.title} [${book.slug}]: ${own}`);
  }
  console.log(`  bölüm verisi: ${(bytes / 1024 / 1024).toFixed(1)} MB`);
}

async function ensureIndexes(db) {
  await db.collection(BOOKS).createIndex({ slug: 1 }, { unique: true });
  await db.collection(SECTIONS).createIndex({ book: 1, index: 1 }, { unique: true });
}

async function writeBook(db, book, sections, { force }) {
  const existing = await db.collection(BOOKS).findOne({ slug: book.slug }, { projection: { contentVersion: 1 } });
  if (existing?.contentVersion === book.contentVersion && !force) {
    console.log(`  ${book.title}: değişiklik yok (sürüm ${book.contentVersion}), atlandı`);
    return;
  }
  const own = sections.filter(section => section.book === book.slug);
  if (own.length) {
    const now = new Date();
    await db.collection(SECTIONS).bulkWrite(own.map(section => ({
      replaceOne: {
        filter: { book: section.book, index: section.index },
        replacement: { ...section, updatedAt: now },
        upsert: true
      }
    })), { ordered: false });
    const removed = await db.collection(SECTIONS).deleteMany({
      book: book.slug,
      index: { $nin: own.map(section => section.index) }
    });
    if (removed.deletedCount) console.log(`  ${book.title}: artık olmayan ${removed.deletedCount} bölüm silindi`);
  }
  await db.collection(BOOKS).updateOne(
    { slug: book.slug },
    { $set: { ...book, updatedAt: new Date() }, $setOnInsert: { createdAt: new Date() } },
    { upsert: true }
  );
  console.log(`  ${book.title}: yazıldı (${own.length} bölüm, sürüm ${book.contentVersion})`);
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const force = args.includes('--force');
  const names = args.filter(arg => !arg.startsWith('--'));
  if (!names.length || names.some(name => !BUILDERS[name])) {
    throw new Error(`Kullanım: node scripts/import-books.js <${Object.keys(BUILDERS).join('|')}> [--dry-run] [--force]`);
  }

  const built = names.map(name => {
    console.log(`${name}: kaynaklar okunuyor ve denetleniyor…`);
    const { books, sections } = BUILDERS[name]();
    // Başka kitabın bölümlerini kullanan kitap (Mealli Kur'an) o kitabın sürümünü taşır.
    const versions = new Map();
    for (const book of books.filter(item => !item.contentOf)) {
      versions.set(book.slug, contentVersion(book, sections.filter(section => section.book === book.slug)));
    }
    for (const book of books) book.contentVersion = versions.get(book.contentOf || book.slug);
    summarize({ books, sections });
    return { books, sections };
  });

  if (dryRun) {
    console.log('\n--dry-run: veritabanına yazılmadı.');
    return;
  }
  if (!process.env.MONGO_URI || !process.env.DB_NAME) throw new Error('MONGO_URI ve DB_NAME tanımlı olmalı (.env).');

  const client = new MongoClient(process.env.MONGO_URI);
  try {
    await client.connect();
    const db = client.db(process.env.DB_NAME);
    await ensureIndexes(db);
    for (const { books, sections } of built) {
      // Bölümleri kendine ait kitaplar önce yazılır, onlara bağlı kitaplar sonra.
      const ordered = [...books].sort((a, b) => Number(Boolean(a.contentOf)) - Number(Boolean(b.contentOf)));
      for (const book of ordered) await writeBook(db, book, sections, { force });
    }
  } finally {
    await client.close();
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error(error.message || error);
    process.exit(1);
  });
}
