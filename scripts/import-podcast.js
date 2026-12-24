'use strict';

// Tefekkür > Dinle > Podcast bölümlerini (Ateizm Fikrine Cevaplar) Spotify'ın herkese açık sayfalarından hazırlar.
//
//   node scripts/import-podcast.js                      # yeni bölümleri ekler, public/podcast.json yazar
//   node scripts/import-podcast.js --dry-run            # yalnız rapor verir, dosyaya yazmaz
//   node scripts/import-podcast.js <bölüm bağlantısı>…  # verilen bölümleri de ekler
//
// Yeni bölümleri sunucu haftada bir kendisi ekler (podcast.service.js); bu script siteyle yayınlanan listeyi günceller.
// Anahtar gerekmez. Podcast sayfası yalnız son 12 kaydı içerir; daha eskiler var olan dosyadan korunur. Arada bölüm
// eksik kalırsa script numaralarını yazar; o bölümlerin Spotify bağlantıları komuta eklenir.

const fs = require('fs');
const path = require('path');
const { createPodcastReader, episodeIdFrom } = require('../src/server/integrations/spotify/podcast-reader');
const { mergeEpisodes, missingNumbers } = require('../src/server/modules/inspiration/podcast.service');

const OUTPUT_FILE = path.join(__dirname, '..', 'public', 'podcast.json');

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const links = args.filter(arg => arg !== '--dry-run');
  const invalid = links.filter(link => !episodeIdFrom(link));
  if (invalid.length > 0) throw new Error(`Spotify bölüm bağlantısı değil: ${invalid.join(', ')}`);

  const previous = fs.existsSync(OUTPUT_FILE) ? JSON.parse(fs.readFileSync(OUTPUT_FILE, 'utf8')).seriler.podcast.items : [];
  const reader = createPodcastReader();
  const { episodes, skipped } = await reader.readEpisodes(links.map(episodeIdFrom));
  skipped.forEach(id => console.warn(`  Bu podcast'in çalınabilir bir bölümü değil, atlandı: ${id}`));
  const items = mergeEpisodes(previous, [...episodes, ...await reader.readLatestEpisodes()]);
  const missing = missingNumbers(items);

  console.log(`podcast: ${items.length} bölüm (${items.length - previous.length} yeni), son bölüm ${items.at(-1).no}`);
  if (missing.length > 0) {
    console.warn(`  Eksik bölümler: ${missing.join(', ')}. Spotify bağlantılarını komuta ekleyin.`);
    process.exitCode = 1;
  }
  if (dryRun) {
    console.log('Dry run: dosyaya yazılmadı.');
    return;
  }
  const output = {
    guncelleme: new Date().toISOString().slice(0, 10),
    seriler: { podcast: { kanalAdi: 'Ateizm Fikrine Cevaplar', items } }
  };
  fs.writeFileSync(OUTPUT_FILE, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  console.log(`Yazıldı: ${path.relative(process.cwd(), OUTPUT_FILE)}`);
}

main().catch(error => {
  console.error('Beklenmeyen hata:', error.message);
  process.exitCode = 1;
});
