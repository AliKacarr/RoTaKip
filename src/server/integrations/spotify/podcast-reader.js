'use strict';

// Tefekkür › Dinle › Podcast: bölümler Spotify'ın herkese açık sayfalarından okunur (anahtar gerekmez).
// Podcast sayfası yalnız son 12 kaydı içerir; daha eskileri podcast.service.js korur.
const SPOTIFY_URL = 'https://open.spotify.com';
const SHOW_ID = '1QIENVd5g588MS1eF1ZcKi';
const EPISODE_ID_PATTERN = /^[A-Za-z0-9]{22}$/;
const REQUEST_TIMEOUT_MS = 20 * 1000;
const FETCH_ATTEMPTS = 3;
const FETCH_CONCURRENCY = 5;

// "https://open.spotify.com/episode/<id>?si=…" ya da "spotify:episode:<id>" → "<id>"
function episodeIdFrom(value) {
  const id = String(value || '').match(/episode[/:]([A-Za-z0-9]+)/)?.[1] || '';
  return EPISODE_ID_PATTERN.test(id) ? id : '';
}

// Başlığın yazımı düzeltilir, sözleri değişmez: "İncil Hz.Muhammed'den mi" → "İncil Hz. Muhammed'den mi".
function cleanTitle(title) {
  return title
    .replace(/[’‘]/g, '\'')
    .replace(/Hz\.(?=\p{L})/gu, 'Hz. ')
    .replace(/(?<!\p{L})Kuran(?!\p{L})/gu, 'Kur\'an')
    .replace(/(?<!\p{L})müslüman/gu, 'Müslüman')
    .replace(/\s+([?!.,])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

// "47. Bölüm - Allah Kainatı Yaratıp Bıraktı mı?" → { no: 47, baslik: "Allah Kainatı Yaratıp Bıraktı mı?" }
function parseTitle(name) {
  const match = String(name || '').match(/^\s*(\d+)\s*\.\s*Bölüm\s*[-–—:]\s*(.+)$/iu);
  return match ? { no: Number(match[1]), baslik: cleanTitle(match[2]) } : null;
}

// Spotify sayfasına gömülü veri: <script id="initialState">base64 JSON</script>
function parsePageState(html) {
  const encoded = String(html || '').match(/<script id="initialState"[^>]*>([^<]+)</)?.[1];
  if (!encoded) throw new Error('Spotify sayfasında bölüm verisi bulunamadı.');
  return JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
}

// Podcast sayfasındaki ya da tek bölüm sayfasındaki bölümler. Yayın tarihi gelmemiş ya da kaldırılmış bölümün adı yoktur;
// numarasız kayıtlar ve başka podcast'lerin (öneriler) bölümleri alınmaz.
function episodesFromState(state) {
  const entities = Object.values(state?.entities?.items || {});
  const listed = entities
    .filter(entity => entity.uri === `spotify:show:${SHOW_ID}`)
    .flatMap(show => show.pages?.items || [])
    .map(item => item.entity?.data);
  const own = entities.filter(entity => entity.showOrAudiobook?.data?.uri === `spotify:show:${SHOW_ID}`);
  return [...listed, ...own].flatMap(episode => {
    const videoId = episodeIdFrom(episode?.uri);
    const title = parseTitle(episode?.name);
    const sureSaniye = Math.floor((Number(episode?.duration?.totalMilliseconds) || 0) / 1000);
    if (!videoId || !title || sureSaniye <= 0 || episode.playability?.playable === false) return [];
    return [{ no: title.no, videoId, baslik: title.baslik, sureSaniye }];
  });
}

function createPodcastReader({ fetchImpl = globalThis.fetch, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  // Spotify arada bir 504 döndürür; ikinci istek genellikle tutar.
  async function fetchState(url) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        const response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return parsePageState(await response.text());
      } catch (error) {
        if (attempt === FETCH_ATTEMPTS) throw new Error(`${url} alınamadı: ${error.message}`, { cause: error });
      }
    }
  }

  // Yayımlanmış son bölümler. Boş liste hata sayılır: podcast'te her zaman bölüm vardır, sayfanın yapısı değişmiştir.
  async function readLatestEpisodes() {
    const episodes = episodesFromState(await fetchState(`${SPOTIFY_URL}/show/${SHOW_ID}`));
    if (episodes.length === 0) throw new Error('Spotify podcast sayfasında bölüm bulunamadı.');
    return episodes;
  }

  // Kimliği verilen bölümler; bu podcast'e ait olmayan ya da çalınamayan bölüm `skipped` listesinde döner.
  async function readEpisodes(ids) {
    const queue = [...ids];
    const episodes = [];
    const skipped = [];
    await Promise.all(Array.from({ length: FETCH_CONCURRENCY }, async () => {
      while (queue.length > 0) {
        const id = queue.shift();
        const episode = episodesFromState(await fetchState(`${SPOTIFY_URL}/episode/${id}`)).find(item => item.videoId === id);
        if (episode) episodes.push(episode);
        else skipped.push(id);
      }
    }));
    return { episodes, skipped };
  }

  return { readEpisodes, readLatestEpisodes };
}

module.exports = {
  createPodcastReader,
  episodeIdFrom,
  episodesFromState,
  parsePageState,
  parseTitle
};
