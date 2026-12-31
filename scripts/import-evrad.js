'use strict';

// node scripts/import-evrad.js --dry-run  |  --apply
// Kitaplık'a evrad kitaplarını ekler: Hizbü'l-Hakaik, Mealli Hizbü'l-Hakaik (aynı metin, `contentOf`),
// Hizbü'l-Kur'an, Celcelûtiye ve Kenzü'l-Arş. Metinler kaynaktan çekilir (Nurpedia'da sabit sürüm numarasıyla),
// ayetler Kitaplık'taki Kur'an metninden alınır (evrad-content.js). Yeniden çalıştırmak kayıtları günceller.
require('dotenv').config({ quiet: true });
const { MongoClient } = require('mongodb');
const { buildCelcelutiye, buildHizbulHakaik, buildHizbulKuran, buildKenzulArs, mealEdition } = require('./evrad-content');

const TIMEOUT_MS = 30000;
const HEADERS = { 'user-agent': 'Mozilla/5.0' };
const NURPEDIA_API = 'https://nurpedia.org/api.php';
// Denetlenen sürümler. Sayfanın yeni hâlini almak için numara değiştirilir ve metin yeniden gözden geçirilir.
const REVISIONS = {
  istigfar: 116950, cevsen: 127673, evrad: 116605, delail: 123026, sekine: 116611, veysel: 94395, tercuman: 127744,
  'ismi-azam': 124885, munacat: 127636, tahmidiye: 116615, hulasa: 122377, dualar: 122340,
  celcelutiye: 127919, hizbulKuran: 101203
};
const KENZ_URL = 'https://sorularlaislamiyet.com/node/4286';

const nurpedia = (role, page, attribution) => ({
  key: 'nurpedia', role, name: 'Nurpedia', url: `https://nurpedia.org/wiki/${encodeURIComponent(page.replace(/ /g, '_'))}`, attribution
});
const QURAN_SOURCES = [
  { key: 'acikkuran', role: 'ayet', name: 'Açık Kuran', url: 'https://acikkuran.com', attribution: 'Ayetler: Açık Kuran (acikkuran.com)' },
  { key: 'kurancilar-json', role: 'ayet-meali', url: 'https://github.com/kurancilar/json', license: 'MIT', attribution: 'Ayet mealleri: Diyanet Vakfı' }
];
const SOURCES = {
  hizbulHakaik: [nurpedia('metin', 'Risale:Hizb-ül Hakaik', 'Metin ve meal: Nurpedia (nurpedia.org)'), ...QURAN_SOURCES],
  hizbulKuran: [nurpedia('ayet-listesi', 'Risale:Hizb-i Azam-ı Kur\'anî', 'Ayet listesi: Nurpedia (nurpedia.org)'), ...QURAN_SOURCES],
  celcelutiye: [nurpedia('metin', 'Risale:Celcelutiye', 'Metin ve meal: Nurpedia (nurpedia.org)')],
  kenzulArs: [{
    key: 'sorularla-islamiyet', role: 'metin', name: 'Sorularla İslamiyet', url: KENZ_URL,
    attribution: 'Metin: Sorularla İslamiyet (sorularlaislamiyet.com)'
  }]
};

async function request(url) {
  const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`Kaynak alınamadı (${response.status}): ${new URL(url).host}`);
  return response;
}

async function fetchPages() {
  const params = new URLSearchParams({
    action: 'query', prop: 'revisions', rvprop: 'ids|content', rvslots: 'main', format: 'json', formatversion: '2',
    revids: Object.values(REVISIONS).join('|')
  });
  const { query } = await (await request(`${NURPEDIA_API}?${params}`)).json();
  const byRevision = new Map((query?.pages || []).flatMap(page => (page.revisions || []).map(item => [item.revid, item.slots.main.content])));
  return Object.fromEntries(Object.entries(REVISIONS).map(([key, revision]) => {
    if (!byRevision.get(revision)) throw new Error(`Nurpedia sayfası alınamadı: ${key} (${revision})`);
    return [key, byRevision.get(revision)];
  }));
}

async function prepare(db) {
  const [pages, kenz, quran] = await Promise.all([
    fetchPages(),
    request(KENZ_URL).then(response => response.text()),
    db.collection('book_sections').find({ book: 'kuran-i-kerim' }, { projection: { index: 1, title: 1, besmele: 1, ayat: 1 } })
      .sort({ index: 1 }).toArray()
  ]);
  const hakaik = buildHizbulHakaik(pages, quran, SOURCES.hizbulHakaik);
  return [
    hakaik,
    { book: mealEdition(hakaik), sections: [] },
    buildHizbulKuran(pages.hizbulKuran, quran, SOURCES.hizbulKuran),
    buildCelcelutiye(pages.celcelutiye, SOURCES.celcelutiye),
    buildKenzulArs(kenz, SOURCES.kenzulArs)
  ];
}

async function save(db, session, changes, current) {
  const updatedAt = new Date();
  await session.withTransaction(async () => {
    for (const { book, sections } of changes) {
      const previous = current.get(book.slug);
      await db.collection('books').updateOne(
        { slug: book.slug }, { $set: { ...book, updatedAt }, $setOnInsert: { createdAt: updatedAt } }, { session, upsert: true }
      );
      if (!sections.length || previous?.contentVersion === book.contentVersion) continue;
      const result = await db.collection('book_sections').bulkWrite(sections.map(section => ({
        updateOne: {
          filter: { book: book.slug, index: section.index }, update: { $set: { blocks: section.blocks, updatedAt } }, upsert: true
        }
      })), { session });
      if (result.matchedCount + result.upsertedCount !== sections.length) throw new Error('Bölüm sayısı uyuşmuyor: ' + book.slug);
      // Kitap kısaldıysa kendi fazla bölümleri kalkar.
      if (previous) await db.collection('book_sections').deleteMany({ book: book.slug, index: { $gt: sections.length } }, { session });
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
    const changes = await prepare(db);
    const existing = await db.collection('books').find({ slug: { $in: changes.map(({ book }) => book.slug) } }).toArray();
    const current = new Map(existing.map(book => [book.slug, book]));
    for (const { book, sections } of changes) {
      const previous = current.get(book.slug);
      if (previous && previous.kind !== 'evrad') throw new Error('Aynı adreste başka bir kitap var: ' + book.slug);
      const state = !previous ? 'eklenecek' : previous.contentVersion === book.contentVersion ? 'metin aynı' : 'güncellenecek';
      console.log(`${book.slug}: ${sections.length || `${book.sectionCount} (ortak)`} bölüm, ${book.contentVersion}, ${state}`);
    }
    if (mode === '--dry-run') return;
    await client.withSession(session => save(db, session, changes, current));
    console.log('Evrad kitapları kaydedildi. Kitaplık listesi en geç 5 dakikada yenilenir.');
  } finally {
    await client.close();
  }
}

main().catch(error => {
  console.error('Aktarım başarısız:', error.message);
  process.exitCode = 1;
});
