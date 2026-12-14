'use strict';

// Makaleler sekmesindeki makalelerin tam metnini kaynak siteden (WordPress REST API) çekip
// `articles` koleksiyonundaki belgelere yazar; makaleler böylece uygulama içinde okunur
// (`/makaleler?makale=<slug>`), uygulamada internetsiz de açılır (public/offline-worker.js).
//
//   node scripts/import-article-contents.js             # içeriği çeker, değişenleri MongoDB'ye yazar
//   node scripts/import-article-contents.js --dry-run   # yalnız rapor verir, veritabanına yazmaz
//   node scripts/import-article-contents.js --force     # kaynakta değişmemiş olanları da yeniden yazar
//
// Gerekli ortam değişkenleri: MONGO_URI, DB_NAME (.env).
// Eşleştirme belgenin `destination_url` alanıyla WordPress yazısının `link` alanı üzerinden yapılır.
// Yazılan alanlar: `slug` (adres için; bir kez verilir, sonra değişmez), `content` (paragraf dizisi,
// düz metin), `reading_minutes`, `source_id`,
// `source_modified`, `content_fetched_at`. Betik tekrar çalıştırılabilir; kaynakta `modified` tarihi
// değişmeyen makalenin içeriği yeniden yazılmaz.

require('dotenv').config();

const { MongoClient } = require('mongodb');

const {
  baseArticleSlug,
  estimateReadingMinutes,
  htmlToParagraphs,
  isArticleSlug,
  sourceSlugFromUrl
} = require('../src/server/modules/content/article-content');

const COLLECTION = 'articles';
const SOURCE_SITE = 'https://www.ateizmfikri.com';
const POSTS_PER_PAGE = 100;
const MAX_PAGES = 50;
const REQUEST_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; RoTaKipImporter/1.0)',
  Accept: 'application/json'
};

function normalizeLink(url) {
  try {
    const parsed = new URL(String(url));
    const pathname = parsed.pathname.endsWith('/') ? parsed.pathname : `${parsed.pathname}/`;
    return `${parsed.hostname.replace(/^www\./, '').toLowerCase()}${decodeURIComponent(pathname).toLowerCase()}`;
  } catch (_error) {
    return '';
  }
}

async function fetchJson(url) {
  const response = await fetch(url, { headers: REQUEST_HEADERS });
  if (!response.ok) throw new Error(`${url} alınamadı (${response.status})`);
  return { data: await response.json(), headers: response.headers };
}

async function fetchAllPosts(site) {
  const posts = [];
  let totalPages = 1;
  for (let page = 1; page <= Math.min(totalPages, MAX_PAGES); page += 1) {
    const params = new URLSearchParams({
      per_page: String(POSTS_PER_PAGE),
      page: String(page),
      orderby: 'id',
      order: 'asc',
      _fields: 'id,link,modified,content'
    });
    const { data, headers } = await fetchJson(`${site}/wp-json/wp/v2/posts?${params.toString()}`);
    if (!Array.isArray(data)) throw new Error('Beklenmeyen WordPress yanıtı');
    posts.push(...data);
    totalPages = Number.parseInt(headers.get('x-wp-totalpages'), 10) || page;
    process.stdout.write(`\rWordPress yazıları alınıyor: ${posts.length}`);
  }
  process.stdout.write('\n');
  return posts;
}

// Kısa adlar `_id` sırasıyla dağıtılır; daha önce verilmiş kısa ad hiç değişmez (paylaşılan bağlantılar
// bozulmasın). Çakışmada "-2", "-3" eklenir.
function assignSlugs(documents) {
  const taken = new Set(documents.map(document => document.slug).filter(isArticleSlug));
  const slugs = new Map();
  for (const document of documents) {
    if (isArticleSlug(document.slug)) {
      slugs.set(String(document._id), document.slug);
      continue;
    }
    const base = baseArticleSlug(sourceSlugFromUrl(document.destination_url)) || String(document._id);
    let candidate = base;
    for (let suffix = 2; taken.has(candidate); suffix += 1) candidate = `${base}-${suffix}`;
    taken.add(candidate);
    slugs.set(String(document._id), candidate);
  }
  return slugs;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const force = args.includes('--force');
  if (!process.env.MONGO_URI || !process.env.DB_NAME) throw new Error('MONGO_URI ve DB_NAME tanımlı olmalı (.env).');

  const posts = await fetchAllPosts(SOURCE_SITE);
  const postsByLink = new Map(posts.map(post => [normalizeLink(post.link), post]));

  const client = new MongoClient(process.env.MONGO_URI);
  await client.connect();
  try {
    const collection = client.db(process.env.DB_NAME).collection(COLLECTION);
    const documents = await collection.find({}, {
      projection: {
        title: 1, destination_url: 1, image_url: 1, slug: 1,
        source_modified: 1, reading_minutes: 1
      }
    }).sort({ _id: 1 }).toArray();
    const slugs = assignSlugs(documents);

    const updates = [];
    const missing = [];
    const matchedLinks = new Set();
    let unchanged = 0;

    for (const document of documents) {
      const link = normalizeLink(document.destination_url);
      const post = postsByLink.get(link);
      const set = {};
      const slug = slugs.get(String(document._id));
      if (document.slug !== slug) set.slug = slug;

      if (!post) {
        missing.push(`${document.title} → ${document.destination_url}`);
      } else {
        matchedLinks.add(link);
        const contentChanged = force || document.source_modified !== post.modified || !document.reading_minutes;
        if (contentChanged) {
          const content = htmlToParagraphs(post.content?.rendered);
          if (content.length) {
            Object.assign(set, {
              content,
              reading_minutes: estimateReadingMinutes(content),
              source_id: post.id,
              source_modified: post.modified,
              content_fetched_at: new Date()
            });
          } else {
            missing.push(`${document.title} → kaynakta metin yok`);
          }
        }
      }
      if (Object.keys(set).length) updates.push({ document, set });
      else unchanged += 1;
    }

    const contentUpdates = updates.filter(item => item.set.content).length;
    console.log(`Veritabanındaki makale: ${documents.length}, WordPress yazısı: ${posts.length}`);
    console.log(`Güncellenecek: ${updates.length} (içerik: ${contentUpdates}), değişmeyen: ${unchanged}`);
    if (missing.length) console.log(`Kaynakta bulunamayan (${missing.length}):\n  ${missing.join('\n  ')}`);
    const extra = posts.filter(post => !matchedLinks.has(normalizeLink(post.link)));
    if (extra.length) {
      console.log(`Sitede olup veritabanında olmayan yazılar (${extra.length}; eklenmedi):\n  ${extra.map(post => post.link).join('\n  ')}`);
    }

    if (dryRun) {
      const sample = updates.find(item => item.set.content);
      if (sample) {
        console.log(`\nÖrnek: ${sample.document.title} (/makaleler?makale=${sample.set.slug || sample.document.slug})`);
        console.log(sample.set.content.slice(0, 2).map(text => `  ${text.slice(0, 160)}…`).join('\n'));
      }
      console.log('\n--dry-run: veritabanına yazılmadı.');
      return;
    }

    if (updates.length) {
      const result = await collection.bulkWrite(updates.map(({ document, set }) => ({
        updateOne: { filter: { _id: document._id }, update: { $set: set } }
      })), { ordered: false });
      console.log(`Yazıldı: ${result.modifiedCount} belge güncellendi.`);
    }
  } finally {
    await client.close();
  }
}

main().catch(error => {
  console.error('Makale içerikleri aktarılamadı:', error);
  process.exitCode = 1;
});
