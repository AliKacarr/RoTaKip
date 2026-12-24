'use strict';

const mongoose = require('mongoose');
const { PROVINCE_PLATES } = require('./tesbihat.service');

// 81 ilin cami listesi `scripts/import-mosques.js` ile `province_mosques` koleksiyonuna bir kez yazılır; sunucu
// listeyi oradan (ve bellekten) verir, kendiliğinden yenilemez. Veritabanında olmayan bir il istenirse (içe aktarma
// bitmeden) liste bir kez Overpass'tan alınıp kaydedilir.
const MOSQUE_COLLECTION = 'province_mosques';
// Overpass'tan alınamayan il için hata kısa bir süre aynen döner (istemcinin yoklamaları Overpass'a art arda gitmesin).
const RETRY_AFTER_FAILURE_MS = 60 * 1000;
// Overpass sorgusu (kamu sunucusu yoğunken dakikayı bulabilir) bu süreyi aşarsa istek beklemeden `pending` döner;
// sorgu arkada sürer, istemci kısa aralıklarla yeniden sorar (barındırmanın istek zaman aşımına takılmasın).
const DEFAULT_WAIT_MS = 20 * 1000;

const PROVINCE_NAMES = Object.freeze(Object.fromEntries(
  Object.entries(PROVINCE_PLATES).map(([province, plate]) => [plate, province])
));

function parsePlate(value) {
  const text = String(value ?? '').trim();
  if (!/^\d{1,2}$/.test(text)) return null;
  const plate = text.padStart(2, '0');
  return Object.hasOwn(PROVINCE_NAMES, plate) ? plate : null;
}

function toResult(plate, entry) {
  return {
    province: { plaka: plate, il: PROVINCE_NAMES[plate] },
    updatedAt: new Date(entry.updatedAt).toISOString(),
    mosques: entry.mosques
  };
}

function defaultGetDb() {
  return mongoose.connection.readyState === 1 ? mongoose.connection.db : null;
}

function createMosqueService({
  findProvinceMosques = null,
  getDb = defaultGetDb,
  now = () => Date.now()
} = {}) {
  const memory = new Map();
  const pending = new Map();
  const failedAt = new Map();

  async function readStored(plate) {
    const db = getDb();
    if (!db) return null;
    try {
      const document = await db.collection(MOSQUE_COLLECTION).findOne({ _id: plate });
      return Array.isArray(document?.mosques) ? { mosques: document.mosques, updatedAt: Number(document.updatedAt) || 0 } : null;
    } catch (error) {
      console.warn(`Cami listesi okunamadı (${plate}):`, error.message);
      return null;
    }
  }

  async function writeStored(plate, entry) {
    const db = getDb();
    if (!db) return;
    try {
      await db.collection(MOSQUE_COLLECTION).replaceOne({ _id: plate }, { _id: plate, il: PROVINCE_NAMES[plate], ...entry }, { upsert: true });
    } catch (error) {
      console.warn(`Cami listesi yazılamadı (${plate}):`, error.message);
    }
  }

  async function fetchAndStore(plate) {
    if (!findProvinceMosques) {
      const error = new Error(`${PROVINCE_NAMES[plate]} için cami listesi henüz hazır değil`);
      error.statusCode = 503;
      throw error;
    }
    const mosques = await findProvinceMosques(plate);
    const entry = { mosques, updatedAt: now() };
    memory.set(plate, entry);
    failedAt.delete(plate);
    await writeStored(plate, entry);
    return entry;
  }

  async function load(plate) {
    let entry = memory.get(plate) || null;
    if (!entry) {
      entry = await readStored(plate);
      if (entry) memory.set(plate, entry);
    }
    if (entry) return entry;
    const failure = failedAt.get(plate);
    if (failure && now() - failure.at < RETRY_AFTER_FAILURE_MS) throw failure.error;
    try {
      return await fetchAndStore(plate);
    } catch (error) {
      failedAt.set(plate, { at: now(), error });
      throw error;
    }
  }

  // Aynı il için aynı anda gelen istekler tek okumayı (ya da tek Overpass sorgusunu) bekler.
  async function listProvinceMosques(plate, { waitMs = DEFAULT_WAIT_MS } = {}) {
    const cached = memory.get(plate);
    if (cached) return toResult(plate, cached);
    if (!pending.has(plate)) {
      const task = load(plate).finally(() => pending.delete(plate));
      // Bekleyen kimse kalmasa da hata yutulur (bir sonraki istekte yeniden denenir).
      task.catch(() => {});
      pending.set(plate, task);
    }
    let timer = null;
    const timeout = new Promise(resolve => { timer = setTimeout(() => resolve(null), waitMs); });
    const entry = await Promise.race([pending.get(plate), timeout]).finally(() => clearTimeout(timer));
    if (!entry) return { pending: true, province: { plaka: plate, il: PROVINCE_NAMES[plate] } };
    return toResult(plate, entry);
  }

  return { listProvinceMosques };
}

module.exports = {
  MOSQUE_COLLECTION,
  PROVINCE_NAMES,
  createMosqueService,
  parsePlate
};
