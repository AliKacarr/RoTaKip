'use strict';

const fs = require('fs');
const path = require('path');

// Podcast bölümleri iki yerdedir: siteyle yayınlanan `public/podcast.json` (`scripts/import-podcast.js` yazar) ve
// sunucunun haftalık kontrolde bulduklarını kaydettiği `podcastler` koleksiyonu (barındırmanın diski kalıcı değildir).
const PODCAST_COLLECTION = 'podcastler';
const PODCAST_ID = 'podcast';
const PODCAST_FILE = 'podcast.json';
// Zamanlanmış iş her gün çağırır, Spotify'a haftada bir gidilir; başarısız kontrol kaydedilmediği için ertesi gün
// yeniden denenir. Birkaç saatlik pay, işin her hafta aynı güne denk gelmesi içindir.
const CHECK_INTERVAL_MS = (7 * 24 - 3) * 60 * 60 * 1000;
const DEFAULT_CACHE_TTL_MS = 10 * 60 * 1000;

// Var olan bölümlere yenileri ekler; aynı numaralı bölümün yeni hâli geçerlidir.
function mergeEpisodes(current, incoming) {
  const byNo = new Map(current.map(item => [item.no, item]));
  incoming.forEach(item => byNo.set(item.no, item));
  return [...byNo.values()].sort((a, b) => a.no - b.no);
}

function missingNumbers(items) {
  const known = new Set(items.map(item => item.no));
  return Array.from({ length: items.at(-1)?.no || 0 }, (_value, index) => index + 1).filter(no => !known.has(no));
}

// Dosya ile kayıttan hangisi daha yeniyse aynı numaralı bölümde onunki geçerlidir.
function combine(file, stored) {
  if (!Array.isArray(stored?.items)) return file.items;
  return stored.guncelleme >= file.guncelleme
    ? mergeEpisodes(file.items, stored.items)
    : mergeEpisodes(stored.items, file.items);
}

function createPodcastService({ getCollection, publicPath, readLatestEpisodes, now = Date.now, cacheTtlMs = DEFAULT_CACHE_TTL_MS }) {
  let cache = null;

  async function readFile() {
    const { guncelleme, seriler } = JSON.parse(await fs.promises.readFile(path.join(publicPath, PODCAST_FILE), 'utf8'));
    return { guncelleme, ...seriler.podcast };
  }

  async function readStored() {
    const collection = await getCollection(PODCAST_COLLECTION);
    return collection.findOne({ _id: PODCAST_ID });
  }

  // Veritabanına ulaşılamazsa siteyle yayınlanan bölümler verilir (önbelleğe alınmaz, sonraki istek yeniden dener).
  async function getTefekkurPodcast() {
    if (cache && cache.expiresAt > now()) return cache.podcast;
    const file = await readFile();
    let stored = null;
    let complete = true;
    try {
      stored = await readStored();
    } catch (error) {
      complete = false;
      console.warn('Podcast kaydı okunamadı:', error.message);
    }
    const podcast = { kanalAdi: file.kanalAdi, items: combine(file, stored) };
    if (complete) cache = { podcast, expiresAt: now() + cacheTtlMs };
    return podcast;
  }

  // Son kontrolün üstünden bir hafta geçmediyse `null` döner. Hata çağırana gider (jobs/schedulers.js günlüğe yazar).
  async function refreshPodcast() {
    const [file, stored] = await Promise.all([readFile(), readStored()]);
    const checkedAt = now();
    if (stored?.kontrolTarihi && checkedAt - new Date(stored.kontrolTarihi).getTime() < CHECK_INTERVAL_MS) return null;

    const current = combine(file, stored);
    const items = mergeEpisodes(current, await readLatestEpisodes());
    const collection = await getCollection(PODCAST_COLLECTION);
    const date = new Date(checkedAt);
    await collection.updateOne(
      { _id: PODCAST_ID },
      { $set: { items, guncelleme: date.toISOString().slice(0, 10), kontrolTarihi: date } },
      { upsert: true }
    );
    cache = null;
    return { total: items.length, added: items.length - current.length, missing: missingNumbers(items) };
  }

  return { getTefekkurPodcast, refreshPodcast };
}

module.exports = {
  PODCAST_COLLECTION,
  createPodcastService,
  mergeEpisodes,
  missingNumbers
};
