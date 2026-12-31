'use strict';

// YouTube Data API istekleri (`YOUTUBE_API_KEY`). Kota Videolar'daki aramayla ortaktır: `playlistItems` ve `videos`
// istekleri 1 birim, `search` 100 birimdir; bu yüzden `search` kullanılmaz.
const API_URL = 'https://www.googleapis.com/youtube/v3';
const REQUEST_TIMEOUT_MS = 8 * 1000;

function createYoutubeRequest({ apiKey = process.env.YOUTUBE_API_KEY, fetchImpl = globalThis.fetch } = {}) {
  return async function request(resource, params) {
    if (!apiKey) throw new Error('YOUTUBE_API_KEY tanımlı değil');
    const response = await fetchImpl(`${API_URL}/${resource}?${new URLSearchParams({ ...params, key: apiKey })}`, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
    if (!response.ok) throw new Error(`YouTube ${resource} isteği başarısız (HTTP ${response.status})`);
    return response.json();
  };
}

// Kanalın yüklemeler listesinin kimliği "UC…" yerine "UU…" ile başlar.
function uploadsPlaylistId(channelId) {
  return `UU${channelId.slice(2)}`;
}

module.exports = { createYoutubeRequest, uploadsPlaylistId };
