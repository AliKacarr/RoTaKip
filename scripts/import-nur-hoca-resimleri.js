'use strict';

// Tefekkür › İzle › Nur Penceresi › Hocalar: sorularlarisale.com'daki hoca resimlerini küçültüp
// public/images/nur-hocalar/<hoca>.webp olarak kaydeder. Dosyası olmayan hocada uygulama baş harflerini gösterir.
//
//   node scripts/import-nur-hoca-resimleri.js            # yalnız eksik resimler
//   node scripts/import-nur-hoca-resimleri.js --yenile   # hepsi yeniden
//
// Site robots.txt'te istekler arasında 10 saniye ister; scripts/import-nur-penceresi.js ile aynı anda çalıştırmayın.

const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');
const { categoryKey, createFetcher } = require('./import-nur-penceresi');

const LECTURERS_PAGE = 'goruntulu-ve-sesli-dersler/sahislara-gore';
const OUTPUT_DIR = path.join(__dirname, '../public/images/nur-hocalar');
// Kartta 56 px görünür; yüksek çözünürlüklü ekranlar için üç katı.
const SIZE = 168;

// Hoca listesi sayfası → [{ slug, resim }]; `resim` site içi yoldur.
function parseLecturerPhotos(html) {
  const photos = new Map();
  for (const [, href, attributes] of html.matchAll(/<a\s[^>]*href="([^"]+)"[^>]*>\s*<img([^>]*)>/g)) {
    const [type, slug, ...rest] = categoryKey(href).split('.');
    const source = attributes.match(/\sdata-src="([^"]+)"/)?.[1] || attributes.match(/\ssrc="([^"]+)"/)?.[1] || '';
    const file = source.match(/^(?:https:\/\/sorularlarisale\.com)?\/(sites\/default\/files\/[^"?#]+\.(?:jpe?g|png|webp))/i)?.[1];
    if (type === 'hoca' && slug && rest.length === 0 && file) photos.set(slug, file);
  }
  return [...photos].map(([slug, resim]) => ({ slug, resim }));
}

async function main() {
  const refresh = process.argv.includes('--yenile');
  const fetchPage = createFetcher();
  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  const existing = new Set(refresh ? [] : await fs.readdir(OUTPUT_DIR));
  const photos = parseLecturerPhotos(await fetchPage(LECTURERS_PAGE));
  if (photos.length === 0) throw new Error('Hoca resmi bulunamadı; sitenin sayfa düzeni değişmiş olabilir');
  let saved = 0;
  for (const { slug, resim } of photos.filter(photo => !existing.has(`${photo.slug}.webp`))) {
    try {
      const image = await fetchPage(resim, { binary: true });
      if (!image) throw new Error('bulunamadı');
      await sharp(image).resize(SIZE, SIZE, { fit: 'cover', position: 'attention' }).webp({ quality: 82 }).toFile(path.join(OUTPUT_DIR, `${slug}.webp`));
      saved += 1;
    } catch (error) {
      console.error(`  ${slug}: alınamadı (${error.message})`);
      process.exitCode = 1;
    }
  }
  console.log(`Bitti: ${photos.length} hoca, ${saved} yeni resim`);
}

if (require.main === module) {
  main().catch(error => {
    console.error('Hoca resimleri aktarılamadı:', error);
    process.exitCode = 1;
  });
}

module.exports = { parseLecturerPhotos };
