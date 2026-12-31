'use strict';

// Bir YouTube kanalının şu anki canlı yayınını bulur (YouTube Data API, `YOUTUBE_API_KEY`). Yayın yeniden başlayınca
// video kimliği değişir. Önce bilinen kimlik sorulur (1 birim); yayın bitmişse kanalın son yüklemelerine bakılır
// (sayfa başına 2 birim).
const { createYoutubeRequest, uploadsPlaylistId } = require('./youtube-api');

const PAGE_SIZE = 50;
// Aylardır süren yayın, günde bir iki video yükleyen kanalda alt sıralara iner.
const MAX_PAGES = 4;

function isLive(video) {
  return video.snippet?.liveBroadcastContent === 'live' && video.status?.embeddable === true;
}

function viewersOf(video) {
  return Number(video.liveStreamingDetails?.concurrentViewers) || 0;
}

function createLiveStreamFinder(options) {
  const request = createYoutubeRequest(options);

  // Kanal aynı anda birden çok yayın yapıyorsa en çok izlenen alınır.
  async function pickLive(videoIds) {
    if (videoIds.length === 0) return '';
    const { items = [] } = await request('videos', { part: 'snippet,status,liveStreamingDetails', id: videoIds.join(',') });
    return items.filter(isLive).sort((a, b) => viewersOf(b) - viewersOf(a))[0]?.id || '';
  }

  // Yayının video kimliği; kanal yayında değilse boş. Hata çağırana gider.
  async function findLiveStream(channelId, knownVideoId) {
    const known = await pickLive(knownVideoId ? [knownVideoId] : []);
    if (known) return known;
    let pageToken = '';
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const uploads = await request('playlistItems', {
        part: 'contentDetails',
        playlistId: uploadsPlaylistId(channelId),
        maxResults: String(PAGE_SIZE),
        ...(pageToken ? { pageToken } : {})
      });
      const found = await pickLive((uploads.items || []).map(item => item.contentDetails?.videoId).filter(Boolean));
      if (found) return found;
      pageToken = uploads.nextPageToken || '';
      if (!pageToken) break;
    }
    return '';
  }

  return { findLiveStream };
}

module.exports = { createLiveStreamFinder };
