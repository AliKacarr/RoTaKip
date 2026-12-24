'use strict';

// Tesbihat › Araçlar › Camiler: 81 ilin cami listesini OpenStreetMap'ten (Overpass API) alıp MongoDB'ye yazar.
// Sunucu listeyi yalnız veritabanından okur; kullanıcı Overpass'ı beklemez.
//
//   node scripts/import-mosques.js              # eksik illeri doldurur (kaldığı yerden devam eder)
//   node scripts/import-mosques.js --hepsi      # bütün illeri yeniden çeker
//   node scripts/import-mosques.js --il=34,06   # yalnız bu plakalar (var olsa da yeniden çekilir)
//   node scripts/import-mosques.js --dry-run    # yalnız rapor verir, veritabanına yazmaz
//
// Gerekli ortam değişkenleri: MONGO_URI, DB_NAME (.env). Kamu Overpass sunucularını yormamak için iller
// sırayla ve aralıklı sorgulanır; bir il başarısız olursa birkaç kez yeniden denenir, olmazsa sonraki ile geçilir.

require('dotenv').config();

const { MongoClient } = require('mongodb');
const { createMosqueFinder } = require('../src/server/integrations/overpass/mosque-finder');
const { MOSQUE_COLLECTION, PROVINCE_NAMES } = require('../src/server/modules/tesbihat/mosque.service');

const PAUSE_MS = 5 * 1000;
const RETRY_DELAYS_MS = [30 * 1000, 90 * 1000, 180 * 1000];

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function parseArgs(argv) {
  const only = argv.find(arg => arg.startsWith('--il='));
  return {
    all: argv.includes('--hepsi'),
    dryRun: argv.includes('--dry-run'),
    plates: only
      ? only.slice(5).split(',').map(plate => plate.trim().padStart(2, '0')).filter(plate => PROVINCE_NAMES[plate])
      : null
  };
}

async function fetchWithRetry(findProvinceMosques, plate) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const mosques = await findProvinceMosques(plate);
      // Her ilde cami vardır: boş yanıt Overpass sunucusunun geçici hatasıdır (bir kez Rize böyle 0 döndü).
      if (!mosques.length) throw new Error('boş liste döndü');
      return mosques;
    } catch (error) {
      if (attempt >= RETRY_DELAYS_MS.length) throw error;
      console.warn(`  ${plate} denemesi başarısız (${error.message}); ${RETRY_DELAYS_MS[attempt] / 1000} sn sonra yeniden denenecek`);
      await sleep(RETRY_DELAYS_MS[attempt]);
    }
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!process.env.MONGO_URI || !process.env.DB_NAME) throw new Error('MONGO_URI ve DB_NAME tanımlı olmalı (.env)');

  const client = new MongoClient(process.env.MONGO_URI);
  await client.connect();
  const collection = client.db(process.env.DB_NAME).collection(MOSQUE_COLLECTION);
  const findProvinceMosques = createMosqueFinder();

  try {
    const existing = new Set((await collection.find({}, { projection: { _id: 1 } }).toArray()).map(doc => doc._id));
    const plates = options.plates
      || Object.keys(PROVINCE_NAMES).sort().filter(plate => options.all || !existing.has(plate));
    console.log(`${plates.length} il işlenecek (veritabanında ${existing.size} il var)`);

    const failed = [];
    let total = 0;
    for (const [index, plate] of plates.entries()) {
      const label = `[${index + 1}/${plates.length}] ${plate} ${PROVINCE_NAMES[plate]}`;
      const startedAt = Date.now();
      try {
        const mosques = await fetchWithRetry(findProvinceMosques, plate);
        total += mosques.length;
        if (!options.dryRun) {
          await collection.replaceOne(
            { _id: plate },
            { _id: plate, il: PROVINCE_NAMES[plate], mosques, updatedAt: Date.now() },
            { upsert: true }
          );
        }
        console.log(`${label}: ${mosques.length} cami (${Math.round((Date.now() - startedAt) / 1000)} sn)`);
      } catch (error) {
        failed.push(plate);
        console.error(`${label}: alınamadı (${error.message})`);
      }
      if (index < plates.length - 1) await sleep(PAUSE_MS);
    }

    console.log(`Bitti: ${plates.length - failed.length} il, ${total} cami${options.dryRun ? ' (dry-run, yazılmadı)' : ''}`);
    if (failed.length) {
      console.log(`Alınamayan iller: ${failed.join(',')}  →  node scripts/import-mosques.js --il=${failed.join(',')}`);
      process.exitCode = 1;
    }
  } finally {
    await client.close();
  }
}

main().catch(error => {
  console.error('Cami listesi hazırlanamadı:', error);
  process.exitCode = 1;
});
