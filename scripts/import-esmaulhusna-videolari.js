'use strict';

// Esmaül Hüsna tefekkür videolarından, `video_channels` içinde tanımlı bir kanala ait olanları
// Videolar sekmesinin koleksiyonlarına (`videolar`, `video_yorumlari`) ekler.
//
//   node scripts/import-esmaulhusna-videolari.js            # ekler
//   node scripts/import-esmaulhusna-videolari.js --dry-run  # yalnız rapor verir, yazmaz
//   node scripts/import-esmaulhusna-videolari.js --kanal=feyyaz  # kanal adı filtresi (varsayılan: feyyaz)
//
// Gerekli ortam değişkenleri: YOUTUBE_API_KEY, MONGO_URI, DB_NAME (.env).
// Betik tekrar çalıştırılabilir: var olan videolara dokunmaz (`$setOnInsert`), yalnız eksik yorumları ekler.
// Kanalı bu kanal olmayan videolar eklenmez; Tefekkür kartı onları YouTube'a yönlendirmeye devam eder.

require('dotenv').config();

const path = require('path');
const { MongoClient } = require('mongodb');

const { extractYoutubeVideoId } = require('../src/server/shared/youtube-links');
const { parseIsoDurationSeconds } = require('../src/server/shared/youtube-links');

const DATA_FILE = path.join(__dirname, '..', 'public', 'esmaulhusna.json');
const VIDEOS_URL = 'https://www.googleapis.com/youtube/v3/videos';
const THREADS_URL = 'https://www.googleapis.com/youtube/v3/commentThreads';
const MAX_TOP_LEVEL = 20;
const MAX_REPLIES = 5;
const SHORTS_MAX_SECONDS = 60;

function argValue(name, fallback) {
  const hit = process.argv.find(arg => arg.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

async function youtubeGet(url, apiKey) {
  const response = await fetch(url, { headers: { 'x-goog-api-key': apiKey } });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const error = new Error(`YouTube API ${response.status}: ${body?.error?.message || response.statusText}`);
    error.reason = body?.error?.errors?.[0]?.reason || '';
    throw error;
  }
  return response.json();
}

async function fetchVideos(videoIds, apiKey) {
  const items = [];
  for (let index = 0; index < videoIds.length; index += 50) {
    const url = new URL(VIDEOS_URL);
    url.searchParams.set('part', 'snippet,contentDetails,statistics,status');
    url.searchParams.set('id', videoIds.slice(index, index + 50).join(','));
    url.searchParams.set('maxResults', '50');
    items.push(...((await youtubeGet(url, apiKey)).items || []));
  }
  return items;
}

// Yorumlar kapalıysa (commentsDisabled) null döner.
async function fetchCommentThreads(videoId, apiKey) {
  const url = new URL(THREADS_URL);
  url.searchParams.set('part', 'snippet,replies');
  url.searchParams.set('videoId', videoId);
  url.searchParams.set('order', 'relevance');
  url.searchParams.set('textFormat', 'plainText');
  url.searchParams.set('maxResults', String(MAX_TOP_LEVEL));
  try {
    return (await youtubeGet(url, apiKey)).items || [];
  } catch (error) {
    if (error.reason === 'commentsDisabled') return null;
    throw error;
  }
}

function buildVideoDocument(item, now) {
  const sureSaniye = parseIsoDurationSeconds(item.contentDetails?.duration);
  const stats = item.statistics || {};
  return {
    videoId: item.id,
    aciklama: item.snippet?.description || '',
    baslik: String(item.snippet?.title || '').trim(),
    begeniSayisi: Number(stats.likeCount) || 0,
    createdAt: now,
    izlenmeSayisi: Number(stats.viewCount) || 0,
    kanalAdi: String(item.snippet?.channelTitle || '').trim(),
    kanalId: item.snippet?.channelId,
    link: `https://www.youtube.com/watch?v=${item.id}`,
    sureSaniye,
    updatedAt: now,
    videoTuru: sureSaniye > 0 && sureSaniye <= SHORTS_MAX_SECONDS ? 'shorts' : 'video',
    yorumSayisi: Number(stats.commentCount) || 0,
    yorumlarKapali: false,
    yuklenmeTarihi: new Date(item.snippet?.publishedAt)
  };
}

function commentDocument(videoId, snippet, commentId, parentId, order, replyCount, now) {
  return {
    yorumId: commentId,
    begeniSayisi: Number(snippet.likeCount) || 0,
    cekimTarihi: now,
    duzenlenmeTarihi: new Date(snippet.updatedAt || snippet.publishedAt),
    kanalSahibiMi: false,
    metin: snippet.textDisplay || snippet.textOriginal || '',
    sira: order,
    ustYorumId: parentId,
    videoId,
    yanitSayisi: replyCount,
    yayinTarihi: new Date(snippet.publishedAt),
    yazarAdi: snippet.authorDisplayName || '',
    yazarKanalId: snippet.authorChannelId?.value || '',
    yazarKanalUrl: snippet.authorChannelUrl || '',
    yazarResimUrl: snippet.authorProfileImageUrl || ''
  };
}

function buildCommentDocuments(videoId, threads, ownerChannelId, now) {
  const documents = [];
  threads.slice(0, MAX_TOP_LEVEL).forEach((thread, order) => {
    const top = thread.snippet?.topLevelComment;
    if (!top?.id || !top.snippet) return;
    documents.push({
      ...commentDocument(videoId, top.snippet, top.id, null, order, Number(thread.snippet.totalReplyCount) || 0, now),
      kanalSahibiMi: top.snippet.authorChannelId?.value === ownerChannelId
    });
    // commentThreads yanıtların yalnız bir bölümünü verir; sıra, yanıt listesi içindeki sıradır.
    (thread.replies?.comments || []).slice(0, MAX_REPLIES).forEach((reply, replyOrder) => {
      if (!reply?.id || !reply.snippet) return;
      documents.push({
        ...commentDocument(videoId, reply.snippet, reply.id, top.id, replyOrder, 0, now),
        kanalSahibiMi: reply.snippet.authorChannelId?.value === ownerChannelId
      });
    });
  });
  return documents;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const channelFilter = new RegExp(argValue('kanal', 'feyyaz'), 'i');
  const { YOUTUBE_API_KEY: apiKey, MONGO_URI, DB_NAME } = process.env;
  if (!apiKey || !MONGO_URI || !DB_NAME) throw new Error('YOUTUBE_API_KEY, MONGO_URI ve DB_NAME gerekli.');

  const names = require(DATA_FILE);
  const videoIds = [...new Set(names
    .map(entry => extractYoutubeVideoId(entry.esmaulhusna_video_url))
    .filter(Boolean))];
  console.log(`${names.length} isim, ${videoIds.length} benzersiz video.`);

  const client = new MongoClient(MONGO_URI);
  await client.connect();
  try {
    const db = client.db(DB_NAME);
    const channels = (await db.collection('video_channels').find().toArray())
      .filter(channel => channelFilter.test(channel.kanalAdi || ''));
    if (channels.length !== 1) {
      throw new Error(`"${channelFilter.source}" ile tam 1 kanal eşleşmeliydi, ${channels.length} eşleşti.`);
    }
    const channel = channels[0];
    console.log(`Kanal: ${channel.kanalAdi} (${channel.kanalId})`);

    const items = await fetchVideos(videoIds, apiKey);
    const missing = videoIds.filter(id => !items.some(item => item.id === id));
    const own = items.filter(item => item.snippet?.channelId === channel.kanalId);
    const others = items.filter(item => item.snippet?.channelId !== channel.kanalId);
    console.log(`Kanalın videosu: ${own.length}, diğer kanallar: ${others.length}, YouTube'da bulunamayan: ${missing.length}`);
    others.forEach(item => console.log(`  atlandı  ${item.id}  [${item.snippet?.channelTitle}]`));
    missing.forEach(id => console.log(`  bulunamadı  ${id}`));

    const videos = db.collection('videolar');
    const comments = db.collection('video_yorumlari');
    const existing = new Set((await videos.find({ videoId: { $in: own.map(item => item.id) } })
      .project({ videoId: 1 }).toArray()).map(row => row.videoId));
    const withComments = new Set(await comments.distinct('videoId', { videoId: { $in: own.map(item => item.id) } }));
    console.log(`Zaten videolar'da: ${existing.size}, yorumu olan: ${withComments.size}`);

    const now = new Date();
    let addedVideos = 0;
    let addedComments = 0;
    for (const item of own) {
      const needsVideo = !existing.has(item.id);
      const needsComments = !withComments.has(item.id);
      if (!needsVideo && !needsComments) continue;

      const threads = needsComments ? await fetchCommentThreads(item.id, apiKey) : [];
      const videoDocument = buildVideoDocument(item, now);
      const commentDocuments = threads ? buildCommentDocuments(item.id, threads, channel.kanalId, now) : [];
      if (threads === null) videoDocument.yorumlarKapali = true;
      console.log(`  ${needsVideo ? 'EKLE ' : 'yorum'}  ${item.id}  ${videoDocument.videoTuru}  `
        + `${commentDocuments.length} yorum${threads === null ? ' (yorumlar kapalı)' : ''}  ${videoDocument.baslik}`);
      if (dryRun) continue;

      if (needsVideo) {
        await videos.updateOne(
          { videoId: item.id },
          {
            $setOnInsert: {
              ...videoDocument,
              yorumGuncellemeTarihi: now,
              yorumSayisiSonCekim: videoDocument.yorumSayisi
            }
          },
          { upsert: true }
        );
        addedVideos += 1;
      }
      if (commentDocuments.length) {
        const result = await comments.bulkWrite(commentDocuments.map(document => ({
          updateOne: { filter: { yorumId: document.yorumId }, update: { $setOnInsert: document }, upsert: true }
        })));
        addedComments += result.upsertedCount;
      }
    }
    console.log(dryRun
      ? 'Kuru çalıştırma: veritabanına yazılmadı.'
      : `Bitti: ${addedVideos} video, ${addedComments} yorum eklendi.`);
  } finally {
    await client.close();
  }
}

main().catch(error => {
  console.error(error.message || error);
  process.exitCode = 1;
});
