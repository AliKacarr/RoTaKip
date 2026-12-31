'use strict';

// Tefekkür › Dinle › Asr-ı Saadet'in bölümlerini hazırlar.
//
//   node scripts/import-asr-i-saadet.js            # YouTube'dan süreleri okur, public/asr-i-saadet.json yazar
//   node scripts/import-asr-i-saadet.js --dry-run  # yalnız rapor verir, dosyaya yazmaz
//
// Gerekli ortam değişkeni: YOUTUBE_API_KEY (.env). Dosya değişince canlı yayının o anki yeri de değişir (süreler ve bölüm
// sayısı yayın akışını belirler, tefekkur-yayin.js).

require('dotenv').config({ quiet: true });

const fs = require('fs');
const path = require('path');

const { ASR_I_SAADET } = require('./data/asr-i-saadet');
const { buildSeries } = require('./import-kirklar');
const { fetchVideoDetails } = require('./import-kuran-videolari');

const OUTPUT_FILE = path.join(__dirname, '..', 'public', 'asr-i-saadet.json');

async function main() {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) throw new Error('YOUTUBE_API_KEY tanımlı değil (.env).');

  const details = await fetchVideoDetails(ASR_I_SAADET.bolumler.map(([videoId]) => videoId), apiKey);
  const { built, skipped } = buildSeries(ASR_I_SAADET, details);
  const hours = built.items.reduce((total, item) => total + item.sureSaniye, 0) / 3600;
  console.log(`${built.baslik}: ${built.items.length} bölüm, ${hours.toFixed(1)} saat`);
  skipped.forEach(text => console.warn(`  Oynatılamıyor, atlandı: ${text}`));

  if (process.argv.includes('--dry-run')) {
    console.log('Dry run: dosyaya yazılmadı.');
    return;
  }
  const output = { guncelleme: new Date().toISOString().slice(0, 10), seriler: { [ASR_I_SAADET.key]: built } };
  fs.writeFileSync(OUTPUT_FILE, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  console.log(`Yazıldı: ${path.relative(process.cwd(), OUTPUT_FILE)}`);
}

if (require.main === module) {
  main().catch(error => {
    console.error('Beklenmeyen hata:', error.message);
    process.exitCode = 1;
  });
}
