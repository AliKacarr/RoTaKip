'use strict';
// Kitaplık için serbestçe kullanılabilen kitap kaynaklarını indirir ve eksiksiz olduklarını denetler.
// Ham kaynaklar `scripts/data/books/` altına olduğu gibi yazılır; veritabanına aktarma ayrı bir adımdır.
//
// Kullanım: node scripts/fetch-book-sources.js [kuran|meal|risale|all]   (varsayılan: all)
//
// Kaynaklar:
//   risale → Risale-i Nur Külliyatı'nın 14 büyük kitabı (Emirdağ iki cilt), RNK Neşriyat baskısının sayfa
//           numaralarıyla sayfa sayfa metin. Hugging Face "risaleinur/risale-nur-audio" veri kümesinin
//           `page-index` görünümü; RNK Neşriyat'ın yazılı izniyle, ATIF ŞARTIYLA ve yalnızca TİCARİ OLMAYAN
//           kullanım için açıktır (reklam, abonelik, ücretli ürün ticari sayılır). Atıf metni:
//           "Risale-i Nur — RNK Neşriyat, izinle". Metin seslendirme için düzlenmiştir: paragraf ayrımı
//           yoktur, başlık ve dipnotlar akışın içindedir.
//   kuran → Tanzil Projesi, Osmanî (Uthmani) hat metni + sure/cüz/sayfa verisi.
//           Lisans: CC BY 3.0, metin DEĞİŞTİRİLMEDEN kullanılır, kaynak (Tanzil Project) ve
//           tanzil.net bağlantısı gösterilir, telif notu metinle birlikte taşınır.
//   meal  → Elmalılı Muhammed Hamdi Yazır'ın 1938'de tamamladığı meal (orijinal dil), Vikikaynak
//           "Kur'an" eseri. Mütercim 1942'de vefat ettiği için eser kamu malıdır. Vikikaynak sayfaları
//           herkesçe değiştirilebildiğinden her sayfanın revizyon numarası da saklanır; içe aktarma
//           bu sabitlenmiş metinle yapılır.

const fs = require('fs');
const path = require('path');

const { parseMealPages } = require('../src/server/modules/books/kuran-content');

const OUT_DIR = path.join(__dirname, 'data', 'books');
const USER_AGENT = 'RoTaKip-book-import/1.0 (https://rotakip.net)';

const TANZIL_TEXT_URL = 'https://tanzil.net/pub/download/index.php?quranType=uthmani&outType=txt-2&agree=true';
const TANZIL_METADATA_URL = 'https://tanzil.net/res/text/metadata/quran-data.xml';
const WIKISOURCE_API = 'https://tr.wikisource.org/w/api.php';
const MEAL_PREFIX = "Kur'an/";

const TOTAL_AYAT = 6236;

const RISALE_DATASET = 'risaleinur/risale-nur-audio';
const RISALE_ROWS_API = 'https://datasets-server.huggingface.co/rows';
const RISALE_PAGE_SIZE = 100;
// Veri kümesindeki kitap kimlikleri → kitap adları (RNK baskısı).
const RISALE_BOOKS = {
  sozler: 'Sözler',
  mektubat: 'Mektubat',
  lemalar: "Lem'alar",
  sualar: 'Şualar',
  tarihce: 'Tarihçe-i Hayat',
  mesnevi: 'Mesnevî-i Nuriye',
  isarat: "İşaratü'l-İ'caz",
  asamusa: 'Asâ-yı Mûsa',
  sikke: 'Sikke-i Tasdik-i Gaybî',
  barla: 'Barla Lâhikası',
  kastamonu: 'Kastamonu Lâhikası',
  emirdag1: 'Emirdağ Lâhikası 1',
  emirdag2: 'Emirdağ Lâhikası 2',
  muhakemat: 'Muhakemat',
  imankufur: 'İman ve Küfür Muvazeneleri'
};

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// İstek sınırına (429) ya da geçici sunucu hatasına takılınca bekleyip yeniden dener.
async function fetchText(url, attempt = 1) {
  const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if ((response.status === 429 || response.status >= 500) && attempt < 6) {
    const retryAfter = Number(response.headers.get('retry-after'));
    await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 5000 * attempt);
    return fetchText(url, attempt + 1);
  }
  if (!response.ok) throw new Error(`${url} → HTTP ${response.status}`);
  return response.text();
}

async function wikiQuery(params) {
  const url = new URL(WIKISOURCE_API);
  for (const [key, value] of Object.entries({ format: 'json', formatversion: '2', ...params })) {
    url.searchParams.set(key, value);
  }
  return JSON.parse(await fetchText(url));
}

function writeOut(name, content) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const file = path.join(OUT_DIR, name);
  fs.writeFileSync(file, content);
  console.log(`  yazıldı: ${path.relative(process.cwd(), file)} (${Math.round(Buffer.byteLength(content) / 1024)} KB)`);
}

// Tanzil sure verisinden { sureNo: ayetSayısı } çıkarır.
function parseSuraAyahCounts(metadataXml) {
  const counts = new Map();
  for (const match of metadataXml.matchAll(/<sura index="(\d+)" ayas="(\d+)"/g)) {
    counts.set(Number(match[1]), Number(match[2]));
  }
  if (counts.size !== 114) throw new Error(`Tanzil verisinde 114 yerine ${counts.size} sure var`);
  return counts;
}

async function loadSuraAyahCounts() {
  const file = path.join(OUT_DIR, 'kuran-tanzil-metadata.xml');
  const xml = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : await fetchText(TANZIL_METADATA_URL);
  return parseSuraAyahCounts(xml);
}

async function fetchKuran() {
  console.log('Kur\'an (Tanzil, Osmanî hat) indiriliyor…');
  const [text, metadata] = await Promise.all([fetchText(TANZIL_TEXT_URL), fetchText(TANZIL_METADATA_URL)]);
  const counts = parseSuraAyahCounts(metadata);

  const seen = new Map();
  for (const line of text.split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue;
    const [sura, aya, body] = line.split('|');
    if (!body?.trim()) throw new Error(`Bozuk satır: ${line.slice(0, 40)}`);
    seen.set(Number(sura), Math.max(seen.get(Number(sura)) || 0, Number(aya)));
  }
  const total = [...seen.values()].reduce((sum, n) => sum + n, 0);
  const wrong = [...counts].filter(([sura, ayas]) => seen.get(sura) !== ayas);
  if (total !== TOTAL_AYAT || wrong.length) {
    throw new Error(`Tanzil metni eksik: ${total} ayet, uyuşmayan sureler: ${wrong.map(([s]) => s).join(', ')}`);
  }
  if (!text.includes('Tanzil Project')) throw new Error('Tanzil telif notu metinde yok');

  writeOut('kuran-tanzil-uthmani.txt', text);
  writeOut('kuran-tanzil-metadata.xml', metadata);
  console.log(`  denetim: 114 sure, ${total} ayet ✓`);
}

async function listMealPages() {
  const titles = [];
  let cont = {};
  do {
    const data = await wikiQuery({
      action: 'query', list: 'allpages', apprefix: MEAL_PREFIX, apnamespace: '0',
      apfilterredir: 'nonredirects', aplimit: '500', ...cont
    });
    titles.push(...data.query.allpages.map(page => page.title));
    cont = data.continue || null;
  } while (cont);
  return titles;
}

async function fetchMealPages(titles) {
  const pages = [];
  for (let i = 0; i < titles.length; i += 50) {
    const data = await wikiQuery({
      action: 'query', prop: 'revisions', rvprop: 'ids|timestamp|content', rvslots: 'main',
      titles: titles.slice(i, i + 50).join('|')
    });
    for (const page of data.query.pages) {
      const revision = page.revisions?.[0];
      if (!revision) throw new Error(`İçerik alınamadı: ${page.title}`);
      pages.push({
        title: page.title,
        revid: revision.revid,
        timestamp: revision.timestamp,
        wikitext: revision.slots.main.content
      });
    }
  }
  return pages;
}

async function fetchMeal() {
  console.log('Elmalılı meali (1938, Vikikaynak) indiriliyor…');
  const counts = await loadSuraAyahCounts();
  const pages = await fetchMealPages(await listMealPages());

  const { bySura, problems } = parseMealPages(pages, counts);

  const sorted = [...bySura].sort(([a], [b]) => a - b).map(([sura, item]) => ({ ...item.page, sura, entries: item.entries }));
  writeOut('kuran-meal-elmalili-1938.json', JSON.stringify({
    source: 'https://tr.wikisource.org/wiki/Kur%27an',
    translator: 'Elmalılı Muhammed Hamdi Yazır',
    note: "Mütercimin 1938'de tamamladığı meal; kamu malı. Metin Vikikaynak'tan, aşağıdaki revizyonlarla sabitlenmiştir.",
    fetchedAt: new Date().toISOString(),
    pages: sorted.map(({ entries: _entries, ...page }) => page)
  }, null, 1));

  const joined = sorted.flatMap(page => page.entries).filter(entry => entry.to > entry.from).length;
  console.log(`  denetim: ${sorted.length} sure sayfası, ${joined} yerde birlikte çevrilmiş ayetler`);
  if (problems.length) {
    console.warn(`  ${problems.length} sorun:`);
    for (const problem of problems) console.warn(`   - ${problem}`);
    process.exitCode = 1;
  } else {
    console.log('  114 sure, 6236 ayet ✓');
  }
}

// Veri kümesinin bir görünümündeki (config) tüm satırları sayfa sayfa indirir.
async function fetchDatasetRows(config) {
  const rows = [];
  let total = Infinity;
  for (let offset = 0; offset < total; offset += RISALE_PAGE_SIZE) {
    const url = new URL(RISALE_ROWS_API);
    url.search = new URLSearchParams({
      dataset: RISALE_DATASET, config, split: 'train',
      offset: String(offset), length: String(RISALE_PAGE_SIZE)
    }).toString();
    const data = JSON.parse(await fetchText(url));
    total = data.num_rows_total;
    rows.push(...data.rows.map(item => item.row));
  }
  if (rows.length !== total) throw new Error(`${config}: ${total} satır yerine ${rows.length} satır alındı`);
  return rows;
}

// Ses kliplerinin künyesi: RNK'nın bölüm/alt bölüm adları ve sayfa aralıkları (içindekiler bunlardan
// çıkarılır) ile ileride sesli dinleme için ses adresleri. Yalnızca 15 kitabın klipleri saklanır.
const CLIP_FIELDS = [
  'book_uid', 'clip_id', 'reader_name', 'section_no', 'section', 'subsection', 'description',
  'page_first', 'page_last', 'duration_sec', 'audio_url'
];

async function fetchRisaleClips(datasetSha) {
  const rows = (await fetchDatasetRows('clips')).filter(row => RISALE_BOOKS[row.book_uid]);
  const clips = rows.map(row => Object.fromEntries(CLIP_FIELDS.map(field => [field, row[field] ?? null])));
  writeOut('risale-rnk-clips.json', JSON.stringify({
    source: `https://huggingface.co/datasets/${RISALE_DATASET}`,
    datasetSha,
    attribution: 'Risale-i Nur sesleri — RNK Neşriyat, izinle',
    fetchedAt: new Date().toISOString(),
    clips
  }, null, 1));
  console.log(`  ${clips.length} ses klibi künyesi`);
}

async function fetchRisale() {
  console.log('Risale-i Nur (RNK Neşriyat, Hugging Face) indiriliyor…');
  const info = JSON.parse(await fetchText(`https://huggingface.co/api/datasets/${RISALE_DATASET}`));
  await fetchRisaleClips(info.sha);
  const rows = await fetchDatasetRows('page-index');

  const problems = [];
  const books = {};
  for (const row of rows) {
    if (!RISALE_BOOKS[row.book_uid]) {
      problems.push(`bilinmeyen kitap kimliği: ${row.book_uid}`);
      continue;
    }
    books[row.book_uid] ||= { name: RISALE_BOOKS[row.book_uid], pages: [] };
    books[row.book_uid].pages.push({ page: row.page, text: row.text });
  }
  const shortPages = [];
  for (const [uid, name] of Object.entries(RISALE_BOOKS)) {
    const book = books[uid];
    if (!book) {
      problems.push(`${name}: hiç sayfa yok`);
      continue;
    }
    book.pages.sort((a, b) => a.page - b.page);
    const first = book.pages[0].page;
    const last = book.pages[book.pages.length - 1].page;
    const present = new Set(book.pages.map(item => item.page));
    const missing = [];
    for (let page = first; page <= last; page++) if (!present.has(page)) missing.push(page);
    if (missing.length) problems.push(`${name}: eksik sayfalar ${missing.join(', ')}`);
    if (present.size !== book.pages.length) problems.push(`${name}: tekrarlanan sayfalar var`);
    for (const item of book.pages) if (item.text.trim().length < 20) shortPages.push(`${uid}:${item.page}`);
    book.firstPage = first;
    book.lastPage = last;
  }

  writeOut('risale-rnk-pages.json', JSON.stringify({
    source: `https://huggingface.co/datasets/${RISALE_DATASET}`,
    datasetSha: info.sha,
    publisher: 'RNK Neşriyat',
    license: 'RNK Neşriyat yazılı izniyle; atıf şartıyla, yalnızca ticari olmayan kullanım',
    attribution: 'Risale-i Nur — RNK Neşriyat, izinle',
    fetchedAt: new Date().toISOString(),
    books
  }, null, 1));

  for (const [uid, book] of Object.entries(books)) {
    console.log(`  ${book.name.padEnd(28)} s. ${book.firstPage}–${book.lastPage} (${book.pages.length} sayfa) [${uid}]`);
  }
  if (shortPages.length) console.log(`  boş/çok kısa sayfalar (${shortPages.length}): ${shortPages.join(', ')}`);
  if (problems.length) {
    console.warn(`  ${problems.length} sorun:`);
    for (const problem of problems) console.warn(`   - ${problem}`);
    process.exitCode = 1;
  } else {
    console.log(`  ${Object.keys(books).length} kitap, ${rows.length} sayfa ✓`);
  }
}

const TASKS = { kuran: fetchKuran, meal: fetchMeal, risale: fetchRisale };

async function main() {
  const which = process.argv[2] || 'all';
  const names = which === 'all' ? Object.keys(TASKS) : [which];
  for (const name of names) {
    if (!TASKS[name]) throw new Error(`Bilinmeyen kaynak: ${name} (kuran | meal | risale | all)`);
    await TASKS[name]();
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error(error.message || error);
    process.exit(1);
  });
}

module.exports = { parseSuraAyahCounts };
