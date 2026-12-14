'use strict';

// Makale görsellerini kaynak siteden (ateizmfikri.com) bir kez indirip kendi sunucumuzdan sunar;
// böylece makale görselleri kaynak sitenin erişilebilirliğine bağlı kalmaz.
//
//   node scripts/download-article-images.js             # indirir, `articles.image_url` alanını yerel adrese çevirir
//   node scripts/download-article-images.js --dry-run   # yalnız indirir/raporlar, veritabanına yazmaz
//   node scripts/download-article-images.js --no-db     # yalnız dosyaları indirir
//
// Her makale için 1024x1024 sürüm indirilir (yoksa özgün adres denenir), WebP'ye çevrilip
// `public/images/articles/<slug>.webp` olarak kaydedilir (boyut aynı kalır, dosya ~10 kat küçülür).
// Veritabanında `image_url` -> `/images/articles/<slug>.webp`, eski adres `source_image_url` alanında
// saklanır; kaynak sitenin 360/600 px adresleri (`thumb_url`, `cover_url`) artık kullanılmadığı için silinir.
// Betik tekrar çalıştırılabilir: dosyası olan makale yeniden indirilmez.
//
// Gerekli ortam değişkenleri: MONGO_URI, DB_NAME (.env).

require('dotenv').config();

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { MongoClient } = require('mongodb');

const { imageSizeVariant, isArticleSlug } = require('../src/server/modules/content/article-content');

const COLLECTION = 'articles';
const TARGET_SIZE = 1024;
const OUTPUT_DIR = path.join(__dirname, '..', 'public', 'images', 'articles');
const PUBLIC_PREFIX = '/images/articles/';
const CONCURRENCY = 2;
const REQUEST_DELAY_MS = 200;
const REQUEST_TIMEOUT_MS = 30000;
const MAX_ATTEMPTS = 3;
const WEBP_QUALITY = 82;
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; RoTaKipImporter/1.0)', Accept: 'image/*' };

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// 404/410: bu adreste görsel yok (sıradaki adres denenir); ağ hatası: yeniden denenir.
async function download(url) {
  let lastError = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      if (response.status === 404 || response.status === 410) return { missing: true };
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      if (!/^image\//.test(response.headers.get('content-type') || '')) throw new Error('görsel değil');
      return { buffer: Buffer.from(await response.arrayBuffer()) };
    } catch (error) {
      lastError = error;
      await sleep(1000 * attempt);
    }
  }
  throw lastError;
}

async function runLimited(items, limit, worker) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) await worker(queue.shift());
  }));
}

function candidateUrls(sourceUrl) {
  const urls = [imageSizeVariant(sourceUrl, TARGET_SIZE), sourceUrl, sourceUrl.replace(/-\d+x\d+(\.\w+)$/, '$1')];
  return [...new Set(urls.filter(Boolean))];
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const noDb = args.includes('--no-db');
  if (!process.env.MONGO_URI || !process.env.DB_NAME) throw new Error('MONGO_URI ve DB_NAME tanımlı olmalı (.env).');

  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const client = new MongoClient(process.env.MONGO_URI);
  await client.connect();
  try {
    const collection = client.db(process.env.DB_NAME).collection(COLLECTION);
    const documents = await collection.find({}, {
      projection: { slug: 1, image_url: 1, source_image_url: 1, title: 1 }
    }).toArray();

    const failures = [];
    const smaller = [];
    const updates = [];
    let downloaded = 0;
    let reused = 0;
    let done = 0;

    await runLimited(documents, CONCURRENCY, async document => {
      const slug = document.slug;
      const sourceUrl = String(document.source_image_url || document.image_url || '');
      done += 1;
      process.stdout.write(`\rİşleniyor: ${done}/${documents.length}`);
      if (!isArticleSlug(slug) || !/^https?:\/\//.test(sourceUrl)) {
        failures.push(`${document._id}: kısa ad veya görsel adresi yok`);
        return;
      }
      const file = path.join(OUTPUT_DIR, `${slug}.webp`);
      if (fs.existsSync(file)) {
        reused += 1;
      } else {
        let image = null;
        let usedUrl = '';
        try {
          for (const url of candidateUrls(sourceUrl)) {
            await sleep(REQUEST_DELAY_MS);
            const result = await download(url);
            if (result.buffer) {
              image = result.buffer;
              usedUrl = url;
              break;
            }
          }
        } catch (error) {
          failures.push(`${slug}: ${error.message}`);
          return;
        }
        if (!image) {
          failures.push(`${slug}: görsel bulunamadı (${sourceUrl})`);
          return;
        }
        const converted = await sharp(image)
          .resize(TARGET_SIZE, TARGET_SIZE, { fit: 'inside', withoutEnlargement: true })
          .webp({ quality: WEBP_QUALITY })
          .toBuffer({ resolveWithObject: true });
        if (converted.info.width < TARGET_SIZE && converted.info.height < TARGET_SIZE) {
          smaller.push(`${slug}: ${converted.info.width}x${converted.info.height} (${usedUrl})`);
        }
        fs.writeFileSync(file, converted.data);
        downloaded += 1;
      }
      updates.push({
        updateOne: {
          filter: { _id: document._id },
          update: {
            $set: { image_url: `${PUBLIC_PREFIX}${slug}.webp`, source_image_url: sourceUrl },
            $unset: { cover_url: '', thumb_url: '' }
          }
        }
      });
    });
    process.stdout.write('\n');

    console.log(`Makale: ${documents.length}, indirilen: ${downloaded}, daha önce indirilmiş: ${reused}, başarısız: ${failures.length}`);
    if (smaller.length) {
      console.log(`1024x1024'ten küçük kalan görseller (${smaller.length}):`);
      smaller.forEach(line => console.log(`  ${line}`));
    }
    if (failures.length) {
      console.log('Başarısız olanlar (bunların veritabanı kaydı değiştirilmedi):');
      failures.forEach(line => console.log(`  ${line}`));
    }

    if (dryRun || noDb) {
      console.log(dryRun ? 'Kuru çalıştırma: veritabanına yazılmadı.' : 'Veritabanı atlandı (--no-db).');
      return;
    }
    if (updates.length) {
      const result = await collection.bulkWrite(updates, { ordered: false });
      console.log(`Yazıldı: ${result.modifiedCount} belge güncellendi.`);
    }
  } finally {
    await client.close();
  }
}

main().catch(error => {
  console.error('\nHata:', error.message);
  process.exitCode = 1;
});
