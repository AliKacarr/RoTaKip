'use strict';

const { parseIsoDurationSeconds } = require('../../shared/youtube-links');
const { createYoutubeRequest, uploadsPlaylistId } = require('./youtube-api');

// Bir kanalın süren serisinin yeni bölümlerini, yüklemelerin başlığındaki bölüm numarasından ("… | 40 Hadis | #B19")
// bulur. Oynatma listesine bakılmaz: kanal bazı bölümleri listeye eklemeyi unutuyor.
const PAGE_SIZE = 50;
// 40 Hadis'in kanalı ayda yaklaşık 20 video yükler; dört sayfa on aylık yüklemeyi kapsar.
const MAX_PAGES = 4;
const PLAYABLE_PRIVACY = new Set(['public', 'unlisted']);

// "Mü'minin Kıskançlığı | 40 Hadis | #B16" → { no: 16, baslik: "Mü'minin Kıskançlığı" }; başka video ise null.
function parseEpisodeTitle(title, series) {
  const parts = String(title || '').split('|').map(part => part.trim());
  const nameIndex = parts.findIndex(part => part.replace(/\s*#B\s?\d+$/, '') === series);
  const no = Number(parts.slice(nameIndex).join(' ').match(/#B\s?(\d+)\b/)?.[1]);
  if (nameIndex < 1 || !no) return null;
  const baslik = parts.slice(0, nameIndex).join(' | ').replaceAll('’', '\'').replace(/\(s\.?a\.?v\.?\)/gi, '(a.s.m.)').replace(/\s+/g, ' ');
  return { no, baslik };
}

function isPlayable(video) {
  const { blocked, allowed } = video?.contentDetails?.regionRestriction || {};
  return video?.status?.embeddable === true
    && PLAYABLE_PRIVACY.has(video.status.privacyStatus)
    && parseIsoDurationSeconds(video.contentDetails?.duration) > 0
    && !blocked?.includes('TR')
    && (!allowed || allowed.includes('TR'));
}

function createEpisodeFinder(options) {
  const request = createYoutubeRequest(options);

  // `after` numarasından sonraki bölümler, numara sırasıyla. Yüklemeler yeniden eskiye geldiğinden bilinen bir bölüm
  // görülünce durulur. Hata çağırana gider.
  async function findNewEpisodes({ channelId, series, after }) {
    const found = new Map();
    let pageToken = '';
    let reachedKnown = false;
    for (let page = 0; page < MAX_PAGES && !reachedKnown; page += 1) {
      const { items = [], nextPageToken = '' } = await request('playlistItems', {
        part: 'snippet,contentDetails',
        playlistId: uploadsPlaylistId(channelId),
        maxResults: String(PAGE_SIZE),
        ...(pageToken ? { pageToken } : {})
      });
      items.forEach(item => {
        const episode = parseEpisodeTitle(item.snippet?.title, series);
        const videoId = item.contentDetails?.videoId;
        if (!episode || !videoId) return;
        if (episode.no <= after) reachedKnown = true;
        else found.set(videoId, episode);
      });
      pageToken = nextPageToken;
      if (!pageToken) break;
    }
    if (found.size === 0) return [];
    const { items: videos = [] } = await request('videos', { part: 'contentDetails,status', id: [...found.keys()].slice(0, PAGE_SIZE).join(',') });
    return videos
      .filter(video => found.has(video.id) && isPlayable(video))
      .map(video => {
        const { no, baslik } = found.get(video.id);
        return { no, videoId: video.id, baslik, konu: '', sureSaniye: parseIsoDurationSeconds(video.contentDetails.duration) };
      })
      .sort((a, b) => a.no - b.no);
  }

  return { findNewEpisodes };
}

module.exports = { createEpisodeFinder, isPlayable, parseEpisodeTitle };
