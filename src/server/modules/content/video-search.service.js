'use strict';

// Videolar araması: `videolar` ve `video_channels` koleksiyonlarının katlanmış (Türkçe harfsiz, küçük harf)
// bir kopyası bellekte tutulur; arama, öneriler ve "Bunu mu demek istediniz" bu kopya üzerinde çalışır.
// Mongo regex'i Türkçe harfleri (ı/İ, ş, ğ) doğru eşleyemez ve her tuşta sorgu atmak pahalıdır.

const { foldText, foldWithMap, matchToken, searchTokens } = require('../../shared/text-search');
const {
  CHANNEL_ID_PATTERN,
  CHANNEL_PROJECTION,
  FEED_SORT,
  VALID_VIDEO_FILTER,
  VIDEO_PROJECTION,
  parseChannelList,
  toPublicChannel,
  toPublicVideo
} = require('./video.service');

const SEARCH_TYPES = new Set(['tumu', 'video', 'shorts', 'yeni']);
const QUERY_MAX_LENGTH = 100;
const RESULTS_DEFAULT_LIMIT = 20;
const RESULTS_MAX_LIMIT = 30;
const MAX_OFFSET = 1000;
const SHORTS_SHELF_LIMIT = 4;
const CHANNEL_LATEST_LIMIT = 4;
const CHANNEL_SHORTS_LIMIT = 50;
// Kanal kartındaki açıklama kayıtta tutulmaz; YouTube Data API'den (channels.list, 1 birim) alınıp bellekte saklanır.
const CHANNEL_API_URL = 'https://www.googleapis.com/youtube/v3/channels';
const CHANNEL_DESCRIPTION_TTL_MS = 24 * 60 * 60 * 1000;
const CHANNEL_DESCRIPTION_RETRY_MS = 10 * 60 * 1000;
const CHANNEL_DESCRIPTION_TIMEOUT_MS = 2500;
const CHANNEL_DESCRIPTION_MAX_LENGTH = 400;
const SUGGEST_LIMIT = 10;
// Öneri üretirken taranacak en çok eşleşen başlık (çok genel sorgularda süre sınırlı kalsın).
const SUGGEST_SCAN_MAX = 4000;
const SUGGEST_MAX_WORDS = 8;
const SUGGEST_MAX_LENGTH = 70;
const CORPUS_MAX = 100000;
const DEFAULT_CORPUS_TTL_MS = 10 * 60 * 1000;
const RESULT_CACHE_TTL_MS = 60 * 1000;
const RESULT_CACHE_MAX = 60;
const FIELD_WEIGHTS = { title: 4, channel: 2 };
const VOCABULARY_MIN_LENGTH = 3;
const CORRECTION_MIN_LENGTH = 4;
// Sıralı listenin sonuna eklenen düşük alakalı sonuçlar: yazımı yakın sözcükler ve en iyi sonuçların kanallarının videoları.
const SIMILAR_WORDS_PER_TOKEN = 4;
const SIMILAR_RESULTS_MAX = 300;
const RELATED_SEEDS = 5;
const RELATED_RESULTS_MAX = 200;
const SNIPPET_LENGTH = 170;

function clampInteger(value, fallback, min, max) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}

// `?q[$ne]=x` gibi nesne değerleri reddedilir (`null`); çok uzun sorgu kırpılır.
function normalizeSearchQuery(value) {
  if (typeof value !== 'string') return null;
  return value.replace(/\s+/g, ' ').trim().slice(0, QUERY_MAX_LENGTH);
}

// Boş değer "tumu"; bilinmeyen değer `null` (rota 400 verir).
function normalizeSearchType(value) {
  if (value === undefined || value === null || value === '') return 'tumu';
  return typeof value === 'string' && SEARCH_TYPES.has(value) ? value : null;
}

// Görünen öneri metni: küçük harf, noktalama yerine boşluk (kesme işareti kalır), tek boşluk.
function cleanSuggestionText(value) {
  return String(value || '')
    .toLocaleLowerCase('tr')
    .replace(/[^\p{L}\p{N}'’]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// İki sözcük arasındaki düzeltme uzaklığı (yer değiştirme dahil); `max`'ı aşınca erken biter.
function editDistance(left, right, max) {
  if (Math.abs(left.length - right.length) > max) return max + 1;
  let previousRow = null;
  let row = Array.from({ length: right.length + 1 }, (_value, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    const next = [i];
    let rowMin = i;
    for (let j = 1; j <= right.length; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      let value = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + cost);
      if (previousRow && i > 1 && j > 1 && left[i - 1] === right[j - 2] && left[i - 2] === right[j - 1]) {
        value = Math.min(value, previousRow[j - 2] + 1);
      }
      next.push(value);
      rowMin = Math.min(rowMin, value);
    }
    if (rowMin > max) return max + 1;
    previousRow = row;
    row = next;
  }
  return row[right.length];
}

// Sözlükte (başlık ve kanal adlarındaki sözcükler) bulunmayan bir sözcüğe en yakın, en sık geçen sözcük.
function closestWord(vocabulary, word) {
  const max = word.length >= 8 ? 2 : 1;
  let best = null;
  for (const [candidate, info] of vocabulary) {
    if (candidate[0] !== word[0] || Math.abs(candidate.length - word.length) > max) continue;
    const distance = editDistance(word, candidate, max);
    if (distance > max) continue;
    if (!best || distance < best.distance || (distance === best.distance && info.count > best.count)) {
      best = { word: candidate, form: info.form, distance, count: info.count };
    }
  }
  return best;
}

// Yazım düzeltmesi: sözlükte olmayan sözcükler en yakın sözcükle değiştirilir; düzeltilmeyen sözcükler
// kullanıcının yazdığı gibi kalır. Değişiklik yoksa `null`.
function correctQuery(vocabulary, query) {
  let changed = false;
  const words = query.split(' ').map(original => {
    const folded = foldText(original);
    if (folded.length < CORRECTION_MIN_LENGTH || folded.includes(' ') || /\d/.test(folded) || vocabulary.has(folded)) {
      return original;
    }
    const best = closestWord(vocabulary, folded);
    if (!best) return original;
    changed = true;
    return best.form;
  });
  return changed ? words.join(' ') : null;
}

// Sorgudaki sözcüklere yazımca yakın (en çok 1-2 harf farkı), sözlükte bulunan sözcükler.
function similarWords(vocabulary, tokens) {
  const found = new Set();
  for (const token of tokens) {
    if (token.length < CORRECTION_MIN_LENGTH || /\d/.test(token)) continue;
    const max = token.length >= 8 ? 2 : 1;
    const candidates = [];
    for (const [candidate, info] of vocabulary) {
      if (candidate === token || candidate[0] !== token[0] || Math.abs(candidate.length - token.length) > max) continue;
      if (editDistance(token, candidate, max) <= max) candidates.push([candidate, info.count]);
    }
    candidates.sort((left, right) => right[1] - left[1]).slice(0, SIMILAR_WORDS_PER_TOKEN).forEach(([word]) => found.add(word));
  }
  return [...found];
}

// Açıklamanın başından tek satıra sığacak kadar alıntı (kesmeyi istemci "…" ile gösterir).
function buildSnippet(description) {
  const text = String(description || '').replace(/\s+/g, ' ').trim();
  if (text.length <= SNIPPET_LENGTH) return text;
  let end = SNIPPET_LENGTH;
  const space = text.lastIndexOf(' ', end);
  if (space > SNIPPET_LENGTH / 2) end = space;
  return text.slice(0, end);
}

function addToVocabulary(vocabulary, text) {
  for (const raw of String(text || '').split(/[^\p{L}\p{N}'’]+/u)) {
    const form = cleanSuggestionText(raw);
    const folded = foldText(form);
    if (folded.length < VOCABULARY_MIN_LENGTH || folded.includes(' ')) continue;
    const info = vocabulary.get(folded);
    if (info) info.count += 1;
    else vocabulary.set(folded, { count: 1, form });
  }
}

function toVideoEntry(document) {
  const video = toPublicVideo(document);
  return {
    video,
    title: foldText(video.title),
    channel: foldText(video.channelName),
    time: Date.parse(video.publishedAt) || 0,
    popularity: Math.log10((Number(video.views) || 0) + 1)
  };
}

function scoreVideo(entry, tokens, phrase) {
  let score = 0;
  let matched = 0;
  for (const token of tokens) {
    const inTitle = matchToken(entry.title, token);
    const inChannel = matchToken(entry.channel, token);
    const best = Math.max(
      inTitle ? FIELD_WEIGHTS.title * inTitle.factor : 0,
      inChannel ? FIELD_WEIGHTS.channel * inChannel.factor : 0
    );
    if (best > 0) {
      matched += 1;
      score += best;
    }
  }
  if (!matched) return null;
  if (matched === tokens.length) score += 3;
  if (phrase && entry.title.includes(phrase)) score += entry.title.startsWith(phrase) ? 10 : 8;
  // Eşit eşleşmelerde çok izlenen video önce gelir.
  return { score: score + entry.popularity * 0.4, matched };
}

// Kanal kartı: kanal adı (ya da @kullanıcı adı) sorguyla aynıysa ya da sorgunun tüm sözcükleri adda
// sözcük başında geçiyorsa. Puan, adın sorguya ne kadar yakın olduğunu gösterir.
function scoreChannel(entry, folded, tokens) {
  const names = [entry.name, entry.handle].filter(Boolean);
  if (names.some(name => name === folded)) return 100;
  if (names.some(name => name.startsWith(folded))) return 60;
  const words = name => name.split(' ');
  const all = names.some(name => tokens.every(token => words(name).some(word => word.startsWith(token))));
  return all ? 30 : 0;
}

function createVideoSearchService({
  getCollection,
  now = Date.now,
  corpusTtlMs = DEFAULT_CORPUS_TTL_MS,
  fetchImpl = globalThis.fetch,
  youtubeApiKey = process.env.YOUTUBE_API_KEY
}) {
  let current = null;
  let pending = null;
  const resultCache = new Map();
  const descriptionCache = new Map();

  // Anahtar yoksa ya da istek başarısızsa boş döner (kart açıklamasız gösterilir); başarısızlık kısa süre tekrar denenmez.
  async function channelDescription(channelId) {
    if (!youtubeApiKey || typeof fetchImpl !== 'function' || !CHANNEL_ID_PATTERN.test(channelId)) return '';
    const cached = descriptionCache.get(channelId);
    if (cached && cached.expiresAt > now()) return cached.value;
    let value = '';
    let ttl = CHANNEL_DESCRIPTION_RETRY_MS;
    try {
      const url = `${CHANNEL_API_URL}?part=snippet&id=${encodeURIComponent(channelId)}&key=${encodeURIComponent(youtubeApiKey)}`;
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(CHANNEL_DESCRIPTION_TIMEOUT_MS) });
      if (response.ok) {
        const body = await response.json();
        value = String(body?.items?.[0]?.snippet?.description || '').replace(/\s+/g, ' ').trim().slice(0, CHANNEL_DESCRIPTION_MAX_LENGTH);
        ttl = CHANNEL_DESCRIPTION_TTL_MS;
      }
    } catch (error) {
      console.warn('Kanal açıklaması alınamadı:', error?.name || error);
    }
    descriptionCache.set(channelId, { value, expiresAt: now() + ttl });
    return value;
  }

  async function buildCorpus() {
    const [videoCollection, channelCollection] = await Promise.all([
      getCollection('videolar'),
      getCollection('video_channels')
    ]);
    const [videoDocuments, channelDocuments] = await Promise.all([
      videoCollection.find(VALID_VIDEO_FILTER, { projection: VIDEO_PROJECTION }).sort(FEED_SORT).limit(CORPUS_MAX).toArray(),
      channelCollection.find({}, { projection: CHANNEL_PROJECTION }).toArray()
    ]);
    const vocabulary = new Map();
    const counts = new Map();
    const videos = videoDocuments.map(document => {
      const entry = toVideoEntry(document);
      addToVocabulary(vocabulary, entry.video.title);
      counts.set(entry.video.channelId, (counts.get(entry.video.channelId) || 0) + 1);
      return entry;
    });
    const channels = channelDocuments
      .filter(document => typeof document.kanalId === 'string' && CHANNEL_ID_PATTERN.test(document.kanalId))
      .map(document => {
        const channel = toPublicChannel(document);
        addToVocabulary(vocabulary, channel.name);
        return {
          channel: { ...channel, videoCount: counts.get(channel.id) || 0 },
          name: foldText(channel.name),
          handle: foldText(channel.handle.replace(/^@/, ''))
        };
      });
    return { videos, channels, vocabulary };
  }

  function refreshCorpus() {
    if (!pending) {
      pending = buildCorpus()
        .then(value => {
          current = { value, createdAt: now() };
          resultCache.clear();
          return value;
        })
        .finally(() => {
          pending = null;
        });
    }
    return pending;
  }

  // Kopya süresi dolunca eski kopyayla yanıt verilir ve arka planda yenisi hazırlanır.
  function loadCorpus() {
    if (current && now() - current.createdAt < corpusTtlMs) return Promise.resolve(current.value);
    if (current) {
      refreshCorpus().catch(error => console.warn('Video arama dizini yenilenemedi:', error));
      return Promise.resolve(current.value);
    }
    return refreshCorpus();
  }

  // Bir sorgunun tüm eşleşmeleri (türden bağımsız) sıralı olarak kısa süre saklanır; sayfalar buradan kesilir.
  // Sıra: 1) gerekli sözcüklerin hepsini içerenler, 2) bir kısmını içerenler, 3) yazımı yakın sözcük içerenler,
  // 4) en iyi sonuçların kanallarının diğer videoları. Böylece liste hemen bitmez; sonlara doğru alaka azalır.
  // `strong`: ilk gruptaki sonuç sayısı (yazım düzeltmesi buna bakar).
  function rankVideos(corpus, query, excluded) {
    const key = `${foldText(query)}|${[...excluded].join(',')}`;
    const cached = resultCache.get(key);
    if (cached && now() - cached.createdAt < RESULT_CACHE_TTL_MS) return cached.value;
    const tokens = searchTokens(query);
    const phrase = tokens.length > 1 ? foldText(query) : '';
    const required = tokens.length <= 2 ? tokens.length : tokens.length - 1;
    const compare = (left, right) => right.matched - left.matched
      || right.score - left.score
      || right.entry.time - left.entry.time;
    const strong = [];
    const loose = [];
    if (tokens.length) {
      for (const entry of corpus.videos) {
        if (excluded.has(entry.video.channelId)) continue;
        const result = scoreVideo(entry, tokens, phrase);
        if (result) (result.matched >= required ? strong : loose).push({ entry, ...result });
      }
      strong.sort(compare);
      loose.sort(compare);
    }
    const ranked = [...strong, ...loose];
    let relevant = ranked.length;
    if (ranked.length || tokens.length) {
      const seen = new Set(ranked.map(item => item.entry));
      const byPopularity = (left, right) => right.entry.popularity - left.entry.popularity || right.entry.time - left.entry.time;
      const similar = similarWords(corpus.vocabulary, tokens);
      if (similar.length) {
        const fuzzy = [];
        for (const entry of corpus.videos) {
          if (seen.has(entry) || excluded.has(entry.video.channelId)) continue;
          if (similar.some(word => matchToken(entry.title, word))) fuzzy.push({ entry });
        }
        fuzzy.sort(byPopularity);
        for (const item of fuzzy.slice(0, SIMILAR_RESULTS_MAX)) {
          seen.add(item.entry);
          ranked.push(item);
        }
      }
      relevant = ranked.length;
      if (ranked.length) {
        const channelIds = new Set(ranked.slice(0, RELATED_SEEDS).map(item => item.entry.video.channelId));
        const related = [];
        for (const entry of corpus.videos) {
          if (channelIds.has(entry.video.channelId) && !seen.has(entry)) related.push({ entry });
        }
        related.sort(byPopularity);
        ranked.push(...related.slice(0, RELATED_RESULTS_MAX));
      }
    }
    const value = { ranked, strong: strong.length, relevant };
    if (resultCache.size >= RESULT_CACHE_MAX) resultCache.delete(resultCache.keys().next().value);
    resultCache.set(key, { value, createdAt: now() });
    return value;
  }

  function findChannel(corpus, query, excluded) {
    const folded = foldText(query);
    const tokens = searchTokens(query, 1);
    if (!folded || !tokens.length) return null;
    let best = null;
    for (const entry of corpus.channels) {
      if (excluded.has(entry.channel.id)) continue;
      const score = scoreChannel(entry, folded, tokens);
      if (score && (!best || score > best.score || (score === best.score && entry.channel.videoCount > best.entry.channel.videoCount))) {
        best = { entry, score };
      }
    }
    if (!best) return null;
    const latest = corpus.videos
      .filter(item => item.video.channelId === best.entry.channel.id && item.video.type === 'video')
      .slice(0, CHANNEL_LATEST_LIMIT)
      .map(item => item.video);
    return { ...best.entry.channel, latest };
  }

  // Sonuçların sonunda "<kanal> kanalından en yeni Shorts" rafı: eşleşen kanalın, yoksa en üstteki sonucun kanalının Shorts'ları (yeniden eskiye).
  function channelShortsShelf(corpus, channelId, excluded) {
    if (!channelId || excluded.has(channelId)) return null;
    const videos = corpus.videos
      .filter(item => item.video.channelId === channelId && item.video.type === 'shorts')
      .slice(0, CHANNEL_SHORTS_LIMIT)
      .map(item => item.video);
    if (!videos.length) return null;
    const channel = corpus.channels.find(entry => entry.channel.id === channelId)?.channel;
    return { channelId, channelName: channel?.name || videos[0].channelName, videos };
  }

  // Sonuç sayfasındaki videolara açıklamadan alıntı eklenir (açıklamalar bellekteki dizinde tutulmaz; sayfa başına tek sorgu).
  async function withSnippets(videos, tokens) {
    if (!videos.length || !tokens.length) return videos;
    try {
      const collection = await getCollection('videolar');
      const documents = await collection
        .find({ videoId: { $in: videos.map(video => video.id) } }, { projection: { _id: 0, videoId: 1, aciklama: 1 } })
        .toArray();
      const descriptions = new Map(documents.map(document => [document.videoId, document.aciklama]));
      return videos.map(video => {
        const snippet = buildSnippet(descriptions.get(video.id));
        return snippet ? { ...video, snippet } : video;
      });
    } catch (error) {
      console.warn('Arama sonuçları için açıklamalar alınamadı:', error);
      return videos;
    }
  }

  // `type`: "tumu" (videolar + ilk sayfada Shorts rafı ve kanal kartı), "video", "shorts" ya da "yeni" (tarihe göre).
  // `exact` verilmezse sonuç yoksa (ya da düzeltilmiş sorgu çok daha fazla sonuç veriyorsa) yazım düzeltmesi önerilir.
  async function search(options = {}) {
    const query = normalizeSearchQuery(options.q);
    const type = normalizeSearchType(options.type);
    if (query === null || !type) return null;
    const offset = clampInteger(options.offset, 0, 0, MAX_OFFSET);
    const limit = clampInteger(options.limit, RESULTS_DEFAULT_LIMIT, 1, RESULTS_MAX_LIMIT);
    const empty = { query, searchedQuery: query, total: 0, videos: [], shorts: [], channel: null, channelShorts: null, correction: null, hasMore: false, nextOffset: null };
    if (!searchTokens(query).length) return empty;

    const excluded = new Set(parseChannelList(options.exclude));
    const corpus = await loadCorpus();
    let searchedQuery = query;
    let ranking = rankVideos(corpus, query, excluded);
    let correction = null;
    if (!options.exact) {
      const corrected = correctQuery(corpus.vocabulary, query);
      if (corrected && foldText(corrected) !== foldText(query)) {
        const correctedRanking = rankVideos(corpus, corrected, excluded);
        if (!ranking.strong && correctedRanking.strong) {
          correction = { query: corrected, applied: true };
          searchedQuery = corrected;
          ranking = correctedRanking;
        } else if (correctedRanking.strong >= Math.max(3, ranking.strong * 3)) {
          correction = { query: corrected, applied: false };
        }
      }
    }

    const { ranked } = ranking;
    const wantShorts = type === 'shorts';
    let list = ranked.filter(item => (item.entry.video.type === 'shorts') === wantShorts);
    // Son yüklenenler: en yeniden eskiye; alakası düşük (kanal bağlantılı) sonuçlar yine sonda kalır.
    if (type === 'yeni') {
      const relevant = new Set(ranked.slice(0, ranking.relevant).map(item => item.entry));
      list = list.slice().sort((left, right) => Number(!relevant.has(left.entry)) - Number(!relevant.has(right.entry))
        || right.entry.time - left.entry.time);
    }
    const slice = list.slice(offset, offset + limit).map(item => item.entry.video);
    const page = type === 'shorts' ? slice : await withSnippets(slice, searchTokens(searchedQuery));
    const hasMore = offset + limit < list.length;
    const firstPage = offset === 0;
    const shortsPerPage = Math.ceil(limit / 4) * SHORTS_SHELF_LIMIT;
    const matchedChannel = firstPage && type !== 'shorts' ? findChannel(corpus, searchedQuery, excluded) : null;
    return {
      query,
      searchedQuery,
      total: list.length,
      videos: page,
      // "Tümü"de her 4 videodan sonra 4 Shorts'luk raf gelir: sayfa başına ceil(limit / 4) raf (1. sayfa ilk raflar, 2. sayfa sonrakiler …).
      shorts: type === 'tumu'
        ? ranked.filter(item => item.entry.video.type === 'shorts')
          .slice(Math.floor(offset / limit) * shortsPerPage, (Math.floor(offset / limit) + 1) * shortsPerPage)
          .map(item => item.entry.video)
        : [],
      channel: matchedChannel && (type === 'tumu' || type === 'video')
        ? {
          ...matchedChannel,
          description: await channelDescription(matchedChannel.id),
          latest: await withSnippets(matchedChannel.latest, searchTokens(searchedQuery))
        }
        : null,
      channelShorts: firstPage && type !== 'shorts'
        ? channelShortsShelf(corpus, matchedChannel?.id || ranked[0]?.entry.video.channelId, excluded)
        : null,
      correction,
      hasMore,
      nextOffset: hasMore ? offset + limit : null
    };
  }

  // Yazarken öneriler: sorgunun bir başlıkta sözcük başında geçtiği yerden sonraki bir-iki sözcükle
  // tamamlanmış ifadeler (ör. "hindistan" → "hindistan cevizi nasıl kırılır") ve önüne bir sözcük eklenmiş
  // biçimler ("evde hindistan cevizi"). Sık geçen ve çok izlenen başlıklardaki ifadeler önce gelir; adı
  // sorguyla başlayan kanallar en üstte yer alır. Yazılmış kısmın kalın gösterilmemesini istemci hesaplar.
  async function suggest(options = {}) {
    const query = normalizeSearchQuery(options.q);
    if (query === null) return null;
    const folded = foldText(query);
    if (!folded) return { query, suggestions: [] };
    const excluded = new Set(parseChannelList(options.exclude));
    const corpus = await loadCorpus();
    const queryWords = folded.split(' ').length;
    const candidates = new Map();
    const add = (text, weight) => {
      const display = cleanSuggestionText(text);
      const key = foldText(display);
      if (!key || key === folded || display.length > SUGGEST_MAX_LENGTH) return;
      const existing = candidates.get(key);
      if (existing) existing.score += weight;
      else candidates.set(key, { text: display, score: weight });
    };

    for (const entry of corpus.channels) {
      if (excluded.has(entry.channel.id)) continue;
      if (entry.name.startsWith(folded) || entry.handle.startsWith(folded)) add(entry.channel.name, 1000 + entry.channel.videoCount);
    }

    let scanned = 0;
    for (const entry of corpus.videos) {
      if (scanned >= SUGGEST_SCAN_MAX) break;
      if (excluded.has(entry.video.channelId)) continue;
      const title = entry.title;
      let index = title.indexOf(folded);
      while (index > 0 && title[index - 1] !== ' ') index = title.indexOf(folded, index + 1);
      if (index === -1) continue;
      scanned += 1;
      const { folded: mapped, map } = foldWithMap(entry.video.title);
      if (mapped !== title) continue;
      const words = [];
      let position = 0;
      for (const word of title.split(' ')) {
        words.push({ start: position, end: position + word.length });
        position += word.length + 1;
      }
      const first = words.findIndex(word => word.start === index);
      if (first === -1) continue;
      const slice = (from, to) => entry.video.title.slice(map[words[from].start][0], map[words[to].end - 1][1]);
      const weight = 1 + entry.popularity * 0.25;
      const last = first + queryWords - 1;
      for (let extra = 0; extra <= 2; extra += 1) {
        const end = last + extra;
        if (end >= words.length || end - first + 1 > SUGGEST_MAX_WORDS) break;
        add(slice(first, end), weight * (extra === 0 ? 1.2 : 1));
      }
      if (first > 0 && last < words.length) add(slice(first - 1, last), weight * 0.5);
    }

    const suggestions = [...candidates.values()]
      .sort((left, right) => right.score - left.score || left.text.length - right.text.length)
      .slice(0, SUGGEST_LIMIT)
      .map(({ text }) => ({ text }));
    return { query, suggestions };
  }

  function clearCache() {
    current = null;
    resultCache.clear();
  }

  return { clearCache, search, suggest };
}

module.exports = {
  QUERY_MAX_LENGTH,
  RESULTS_DEFAULT_LIMIT,
  SHORTS_SHELF_LIMIT,
  cleanSuggestionText,
  correctQuery,
  createVideoSearchService,
  editDistance,
  normalizeSearchQuery,
  normalizeSearchType
};
