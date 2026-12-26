'use strict';

// Tefekkür › İzle › Mekke ve Medine: Suudi Arabistan'ın 24 saat süren iki yayını. `key` istemcideki
// `ns.SECTIONS['mekke-medine'].yayinlar` anahtarıdır. `videoId` Aralık 2026'daki yayındır; yayın yenilenince yenisi
// kanaldan bulunur (integrations/youtube/live-stream-finder.js), YouTube'a ulaşılamazsa bu kullanılır.
const BROADCASTS = Object.freeze([
  { key: 'mekke', channelId: 'UCos52azQNBgW63_9uDJoPDA', videoId: 'IsJTAdC3-Jw' },
  { key: 'medine', channelId: 'UCROKYPep-UuODNwyipe6JMw', videoId: 'lsOqkXH9reI' }
]);
const DEFAULT_CACHE_TTL_MS = 10 * 60 * 1000;
const FAILURE_CACHE_TTL_MS = 2 * 60 * 1000;

function createLiveBroadcastService({ findLiveStream, now = Date.now, cacheTtlMs = DEFAULT_CACHE_TTL_MS }) {
  const known = new Map(BROADCASTS.map(({ key, videoId }) => [key, videoId]));
  let cache = null;

  // `canli: false` yalnız kanalın yayında olmadığı kesinse döner; sorulamadıysa bilinen yayın sürüyor sayılır.
  async function check({ key, channelId }) {
    try {
      const videoId = await findLiveStream(channelId, known.get(key));
      if (videoId) known.set(key, videoId);
      return { ok: true, item: { key, videoId: known.get(key), canli: Boolean(videoId) } };
    } catch (error) {
      console.warn(`Canlı yayın (${key}) kontrol edilemedi:`, error.message);
      return { ok: false, item: { key, videoId: known.get(key), canli: true } };
    }
  }

  // Aynı anda gelen istekler tek kontrolü paylaşır.
  function listTefekkurBroadcasts() {
    if (cache && cache.expiresAt > now()) return cache.promise;
    const entry = { expiresAt: now() + cacheTtlMs, promise: null };
    entry.promise = Promise.all(BROADCASTS.map(check)).then(results => {
      if (results.some(result => !result.ok)) entry.expiresAt = Math.min(entry.expiresAt, now() + FAILURE_CACHE_TTL_MS);
      return results.map(result => result.item);
    });
    cache = entry;
    return entry.promise;
  }

  return { listTefekkurBroadcasts };
}

module.exports = { BROADCASTS, createLiveBroadcastService };
