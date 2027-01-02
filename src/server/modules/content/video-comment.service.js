'use strict';

const crypto = require('node:crypto');
const { ObjectId } = require('mongoose').mongo;
const { isVideoId } = require('./video.service');

// YouTube yorumları (`video_yorumlari`) repo dışındaki bir süreçle doldurulur ve yalnız okunur.
// Site kullanıcılarının yorumları YouTube'a gönderilmez; ayrı koleksiyonda tutulur. Yorum yazmak için
// giriş gerekmez: kişi takma ad seçer, sunucu ona herkese açık bir yazar kimliği (`yazarId`) ve gizli bir
// anahtar (token) verir. Token yalnız oluşturulduğunda bir kez döner; sunucuda yalnız SHA-256 özeti tutulur.
// Kişi kendi yorumunu bu anahtarla düzenleyebilir ve silebilir; başkasının yorumunu bildirebilir (bildirimler
// `video_yorum_bildirimleri`nde saklanır; site yöneticisinin gizlediği yorum orada `gizli: true` olur ve
// listelenmez, modules/activity/admin-overview.service.js). Beğeni/beğenmeme tepkileri de yazar kimliğiyle tutulur.
const YOUTUBE_COMMENTS = 'video_yorumlari';
const SITE_COMMENTS = 'video_kullanici_yorumlari';
const REACTIONS = 'video_yorum_begenileri';
const AUTHORS = 'video_yorum_yazarlari';
const REPORTS = 'video_yorum_bildirimleri';
const REPORT_REASONS = new Set(['spam', 'taciz', 'uygunsuz', 'diger']);

const MAX_TEXT_LENGTH = 1000;
const NAME_MIN_LENGTH = 2;
const NAME_MAX_LENGTH = 30;
const MAX_YOUTUBE_DOCUMENTS = 400;
const MAX_SITE_DOCUMENTS = 1000;
const MAX_SITE_TOP_LEVEL = 100;
const MAX_SITE_REPLIES_PER_PARENT = 50;

const TOKEN_PATTERN = /^[\w-]{43}$/;
const COMMENT_ID_PATTERN = /^[\w.-]{1,120}$/;
const SITE_COMMENT_ID_PATTERN = /^[a-f\d]{24}$/;
const NAME_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u;

const YOUTUBE_PROJECTION = {
  _id: 0,
  yorumId: 1,
  ustYorumId: 1,
  sira: 1,
  metin: 1,
  begeniSayisi: 1,
  yanitSayisi: 1,
  yayinTarihi: 1,
  duzenlenmeTarihi: 1,
  kanalSahibiMi: 1,
  yazarAdi: 1,
  yazarResimUrl: 1
};

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function createToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function createAuthorId() {
  return crypto.randomBytes(8).toString('hex');
}

// Her yazara ilk oluşturulduğunda "Okur 4821" gibi varsayılan bir ad verilir; kişi bunu Hesabım'dan değiştirir.
function createDefaultAuthorName() {
  return `Okur ${crypto.randomInt(1000, 10000)}`;
}

function isToken(value) {
  return typeof value === 'string' && TOKEN_PATTERN.test(value);
}

function isCommentId(value) {
  return typeof value === 'string' && COMMENT_ID_PATTERN.test(value);
}

function toSiteObjectId(value) {
  return typeof value === 'string' && SITE_COMMENT_ID_PATTERN.test(value) ? new ObjectId(value) : null;
}

// Satır sonları LF olur, boşluklar kırpılır, art arda en çok iki boş satır kalır.
function normalizeCommentText(value) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Takma ad: 2–30 karakter; harf/rakamla başlar, harf, rakam, boşluk, nokta, alt çizgi, tire içerebilir.
function normalizeAuthorName(value) {
  if (typeof value !== 'string') return null;
  const name = value.replace(/\s+/g, ' ').trim();
  if (name.length < NAME_MIN_LENGTH || name.length > NAME_MAX_LENGTH) return null;
  return NAME_PATTERN.test(name) ? name : null;
}

function toIsoDate(value) {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.toISOString() : null;
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

// YouTube yazar resimleri yalnız https ve YouTube görsel sunucularından kabul edilir (istemci de denetler).
function safeAuthorImage(url) {
  if (typeof url !== 'string' || !url.startsWith('https://')) return '';
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host.endsWith('.ggpht.com') || host.endsWith('.googleusercontent.com') ? url.replace(/=s\d+(-|$)/, '=s88$1') : '';
  } catch (_error) {
    return '';
  }
}

function toCount(value) {
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
}

function toPublicYoutubeComment(document, { likes, myReaction }) {
  const published = toIsoDate(document.yayinTarihi);
  const edited = toIsoDate(document.duzenlenmeTarihi);
  return {
    id: document.yorumId,
    source: 'youtube',
    parentId: document.ustYorumId || null,
    authorName: String(document.yazarAdi || '').trim() || 'YouTube kullanıcısı',
    authorImage: safeAuthorImage(document.yazarResimUrl),
    authorId: null,
    isChannelOwner: document.kanalSahibiMi === true,
    text: String(document.metin || ''),
    likes: toCount(document.begeniSayisi) + likes,
    myReaction,
    publishedAt: published,
    edited: Boolean(published && edited && edited > published),
    order: Number.isFinite(document.sira) ? document.sira : null,
    replyCount: 0,
    moreOnYoutube: false,
    replyTo: null,
    replies: []
  };
}

function toPublicSiteComment(document, { likes, myReaction }) {
  return {
    id: String(document._id),
    source: 'site',
    parentId: document.ustYorumId || null,
    authorName: String(document.yazarAdi || '').trim() || 'Ziyaretçi',
    authorImage: '',
    authorId: document.yazarId || null,
    isChannelOwner: false,
    text: String(document.metin || ''),
    likes,
    myReaction,
    publishedAt: toIsoDate(document.olusturmaTarihi),
    edited: Boolean(document.duzenlenmeTarihi),
    order: null,
    replyCount: 0,
    moreOnYoutube: false,
    replyTo: null,
    replies: []
  };
}

function byDateAscending(left, right) {
  return (Date.parse(left.publishedAt) || 0) - (Date.parse(right.publishedAt) || 0);
}

function createVideoCommentService({ getCollection, now = () => new Date() }) {
  async function findAuthor(token) {
    if (!isToken(token)) return null;
    const authors = await getCollection(AUTHORS);
    return authors.findOne({ tokenHash: hashToken(token) });
  }

  async function insertAuthor(name = null) {
    const authors = await getCollection(AUTHORS);
    const token = createToken();
    const authorName = name || createDefaultAuthorName();
    const author = { yazarId: createAuthorId(), tokenHash: hashToken(token), ad: authorName, olusturmaTarihi: now() };
    await authors.insertOne(author);
    return { author, credentials: { id: author.yazarId, token, name: authorName } };
  }

  async function findVideo(videoId) {
    const videos = await getCollection('videolar');
    return videos.findOne({ videoId }, { projection: { _id: 0, videoId: 1, yorumSayisi: 1, yorumlarKapali: 1 } });
  }

  // Yorumun bu videoya ait olup olmadığı ve (YouTube'da) belgedeki beğeni sayısı.
  async function findAnyComment(videoId, commentId) {
    const siteId = toSiteObjectId(commentId);
    if (siteId) {
      const siteComments = await getCollection(SITE_COMMENTS);
      const document = await siteComments.findOne({ _id: siteId, videoId });
      if (document) return { source: 'site', document, baseLikes: 0 };
    }
    const youtubeComments = await getCollection(YOUTUBE_COMMENTS);
    const document = await youtubeComments.findOne({ yorumId: commentId, videoId }, { projection: YOUTUBE_PROJECTION });
    return document ? { source: 'youtube', document, baseLikes: toCount(document.begeniSayisi) } : null;
  }

  // Yanıtlar yalnız üst yorumlara bağlanır (YouTube gibi tek seviye).
  async function findTopLevelComment(videoId, commentId) {
    const found = await findAnyComment(videoId, commentId);
    if (!found || found.document.ustYorumId) return null;
    return found;
  }

  // Site yöneticisinin gizlediği yorumların kimlikleri. Yorum belgesinde tutulmaz: YouTube yorumlarını dışarıdaki
  // süreç yeniden yazar.
  async function findHiddenIds(videoId) {
    const reports = await (await getCollection(REPORTS))
      .find({ videoId, gizli: true }, { projection: { _id: 0, yorumId: 1 } })
      .toArray();
    return new Set(reports.map(report => report.yorumId));
  }

  // Bir videonun YouTube ve site yorumları; yanıtlar üst yorumların içine gömülür. Sıralama istemcide yapılır
  // ("En popüler": YouTube sırası, "En yeni": tarih). Token verilirse kişinin kendi tepkileri işaretlenir.
  async function listComments(videoId, { token } = {}) {
    if (!isVideoId(videoId)) return null;
    const [video, allYoutubeComments, allSiteComments, reactions, author, hiddenIds] = await Promise.all([
      findVideo(videoId),
      getCollection(YOUTUBE_COMMENTS).then(collection => collection
        .find({ videoId }, { projection: YOUTUBE_PROJECTION })
        .sort({ ustYorumId: 1, sira: 1 })
        .limit(MAX_YOUTUBE_DOCUMENTS)
        .toArray()),
      getCollection(SITE_COMMENTS).then(collection => collection
        .find({ videoId })
        .sort({ olusturmaTarihi: -1 })
        .limit(MAX_SITE_DOCUMENTS)
        .toArray()),
      getCollection(REACTIONS).then(collection => collection
        .find({ videoId }, { projection: { _id: 0, yorumId: 1, yazarId: 1, deger: 1 } })
        .toArray()),
      findAuthor(token),
      findHiddenIds(videoId)
    ]);
    if (!video) return { found: false };

    // Gizlenen yorumun yanıtları da gizlenir.
    const isVisible = (id, parentId) => !hiddenIds.has(id) && !hiddenIds.has(parentId);
    const youtubeComments = allYoutubeComments.filter(document => isVisible(document.yorumId, document.ustYorumId));
    const siteComments = allSiteComments.filter(document => isVisible(String(document._id), document.ustYorumId));

    const likeCounts = new Map();
    const mine = new Map();
    for (const reaction of reactions) {
      if (reaction.deger === 1) likeCounts.set(reaction.yorumId, (likeCounts.get(reaction.yorumId) || 0) + 1);
      if (author && reaction.yazarId === author.yazarId) mine.set(reaction.yorumId, reaction.deger === -1 ? -1 : 1);
    }
    const stats = id => ({ likes: likeCounts.get(id) || 0, myReaction: mine.get(id) || 0 });

    const topLevel = new Map();
    const youtubeReplies = [];
    for (const document of youtubeComments) {
      if (!document.yorumId) continue;
      const comment = toPublicYoutubeComment(document, stats(document.yorumId));
      if (comment.parentId) youtubeReplies.push(comment);
      else {
        comment.replyTotal = toCount(document.yanitSayisi);
        topLevel.set(comment.id, comment);
      }
    }
    const youtubeTop = [...topLevel.values()].sort((left, right) => (left.order ?? 0) - (right.order ?? 0));
    for (const reply of youtubeReplies) topLevel.get(reply.parentId)?.replies.push(reply);

    const siteTop = [];
    const siteReplies = [];
    const newestFirst = [...siteComments].sort((left, right) => (right.olusturmaTarihi || 0) - (left.olusturmaTarihi || 0));
    for (const document of newestFirst) {
      const comment = toPublicSiteComment(document, stats(String(document._id)));
      if (!comment.parentId) {
        if (siteTop.length < MAX_SITE_TOP_LEVEL) {
          siteTop.push(comment);
          topLevel.set(comment.id, comment);
        }
      } else {
        comment.parentAuthorName = String(document.ustYazarAdi || '').trim();
        siteReplies.push(comment);
      }
    }

    // Üst yorumu bulunamayan site yanıtı (ör. YouTube yorumu 30 günlük TTL ile silindi) üst seviyede,
    // kime yanıt verildiği "@ad" ile gösterilerek listelenir.
    const orphans = [];
    for (const reply of siteReplies.sort(byDateAscending)) {
      const parent = topLevel.get(reply.parentId);
      if (parent) {
        if (parent.replies.filter(item => item.source === 'site').length < MAX_SITE_REPLIES_PER_PARENT) parent.replies.push(reply);
      } else {
        orphans.push({ ...reply, parentId: null, replyTo: reply.parentAuthorName || null });
      }
    }

    const comments = [...youtubeTop, ...siteTop, ...orphans.reverse()].map(comment => {
      const youtubeReplyCount = comment.replies.filter(reply => reply.source === 'youtube').length;
      const siteReplyCount = comment.replies.length - youtubeReplyCount;
      const youtubeTotal = Math.max(comment.replyTotal || 0, youtubeReplyCount);
      comment.replies.sort(byDateAscending);
      comment.replies.forEach(reply => {
        delete reply.parentAuthorName;
      });
      const rest = { ...comment };
      delete rest.replyTotal;
      delete rest.parentAuthorName;
      return {
        ...rest,
        replyCount: youtubeTotal + siteReplyCount,
        moreOnYoutube: youtubeTotal > youtubeReplyCount
      };
    });

    const youtubeTopCount = youtubeTop.length + youtubeReplies.length;
    const youtubeCount = Number.isFinite(video.yorumSayisi) ? Math.max(video.yorumSayisi, youtubeTopCount) : youtubeTopCount;
    return {
      found: true,
      count: youtubeCount + siteComments.length,
      disabled: video.yorumlarKapali === true,
      comments
    };
  }

  // Yorum (ya da yanıt) yazar. Token yoksa takma ad zorunludur ve yeni yazar oluşturulur; dönen
  // `author.token` istemcide saklanır. Sonuç `{ ok, reason }` biçimindedir; rota durumu `reason`dan seçer.
  async function createComment({ videoId, text, parentId = null, token = null, name = null }) {
    if (!isVideoId(videoId)) return { ok: false, reason: 'INVALID' };
    const body = normalizeCommentText(text);
    if (!body) return { ok: false, reason: 'EMPTY' };
    if (body.length > MAX_TEXT_LENGTH) return { ok: false, reason: 'TOO_LONG' };
    if (parentId !== null && parentId !== undefined && parentId !== '' && !isCommentId(parentId)) {
      return { ok: false, reason: 'INVALID' };
    }

    let author = null;
    if (token) {
      author = await findAuthor(token);
      if (!author) return { ok: false, reason: 'UNAUTHORIZED' };
    }
    const requestedName = name === null || name === undefined || name === '' ? null : normalizeAuthorName(name);
    if (name && !requestedName) return { ok: false, reason: 'INVALID_NAME' };

    const video = await findVideo(videoId);
    if (!video) return { ok: false, reason: 'NOT_FOUND' };
    if (video.yorumlarKapali === true) return { ok: false, reason: 'DISABLED' };

    let parent = null;
    if (parentId) {
      parent = await findTopLevelComment(videoId, parentId);
      if (!parent) return { ok: false, reason: 'PARENT_NOT_FOUND' };
    }

    let credentials = null;
    if (!author) {
      const created = await insertAuthor(requestedName);
      author = created.author;
      credentials = created.credentials;
    } else if (!author.ad) {
      // Eski kayıtlardaki adsız yazara ilk yorumunda (istenen ya da varsayılan) ad verilir.
      const authorName = requestedName || createDefaultAuthorName();
      const authors = await getCollection(AUTHORS);
      await authors.updateOne({ yazarId: author.yazarId }, { $set: { ad: authorName } });
      author = { ...author, ad: authorName };
      credentials = { id: author.yazarId, name: authorName };
    }

    const document = {
      videoId,
      ustYorumId: parent ? (parent.source === 'site' ? String(parent.document._id) : parent.document.yorumId) : null,
      ustYazarAdi: parent ? String(parent.document.yazarAdi || '').trim() : null,
      metin: body,
      yazarId: author.yazarId,
      yazarAdi: author.ad,
      olusturmaTarihi: now()
    };
    const siteComments = await getCollection(SITE_COMMENTS);
    const result = await siteComments.insertOne(document);
    const comment = toPublicSiteComment({ ...document, _id: result.insertedId }, { likes: 0, myReaction: 0 });
    return { ok: true, comment, author: credentials };
  }

  // Beğeniden/yorumdan önce kimliği olmayan kişi için yazar; ad verilmezse varsayılan ad atanır, verilirse doğrulanır.
  async function createAuthor({ name = null } = {}) {
    const requestedName = name ? normalizeAuthorName(name) : null;
    if (name && !requestedName) return { ok: false, reason: 'INVALID_NAME' };
    const { credentials } = await insertAuthor(requestedName);
    return { ok: true, author: credentials };
  }

  async function renameAuthor({ token, name }) {
    const author = await findAuthor(token);
    if (!author) return { ok: false, reason: 'UNAUTHORIZED' };
    const requestedName = normalizeAuthorName(name);
    if (!requestedName) return { ok: false, reason: 'INVALID_NAME' };
    const [authors, siteComments] = await Promise.all([getCollection(AUTHORS), getCollection(SITE_COMMENTS)]);
    await authors.updateOne({ yazarId: author.yazarId }, { $set: { ad: requestedName } });
    await siteComments.updateMany({ yazarId: author.yazarId }, { $set: { yazarAdi: requestedName } });
    return { ok: true, author: { id: author.yazarId, name: requestedName } };
  }

  // value: 1 (beğen), -1 (beğenme), 0 (kaldır). Yorum ve kişi başına tek tepki tutulur.
  async function setReaction({ videoId, commentId, token, value }) {
    if (!isVideoId(videoId) || !isCommentId(commentId) || ![1, -1, 0].includes(value)) {
      return { ok: false, reason: 'INVALID' };
    }
    const author = await findAuthor(token);
    if (!author) return { ok: false, reason: 'UNAUTHORIZED' };
    const found = await findAnyComment(videoId, commentId);
    if (!found) return { ok: false, reason: 'NOT_FOUND' };
    const reactions = await getCollection(REACTIONS);
    const key = { yorumId: commentId, yazarId: author.yazarId };
    if (value === 0) await reactions.deleteOne(key);
    else await reactions.updateOne(key, { $set: { videoId, deger: value, tarih: now() } }, { upsert: true });
    const siteLikes = await reactions.countDocuments({ yorumId: commentId, deger: 1 });
    return { ok: true, likes: found.baseLikes + siteLikes, myReaction: value };
  }

  // Kişi yalnız kendi yorumunu silebilir; yorumla birlikte site yanıtları ve tepkileri de silinir.
  async function deleteComment({ videoId, commentId, token }) {
    if (!isVideoId(videoId)) return { ok: false, reason: 'INVALID' };
    const siteId = toSiteObjectId(commentId);
    if (!siteId) return { ok: false, reason: 'INVALID' };
    const author = await findAuthor(token);
    if (!author) return { ok: false, reason: 'UNAUTHORIZED' };
    const siteComments = await getCollection(SITE_COMMENTS);
    const document = await siteComments.findOne({ _id: siteId, videoId });
    if (!document) return { ok: false, reason: 'NOT_FOUND' };
    if (document.yazarId !== author.yazarId) return { ok: false, reason: 'FORBIDDEN' };
    const replies = document.ustYorumId
      ? []
      : await siteComments.find({ videoId, ustYorumId: commentId }, { projection: { _id: 1 } }).toArray();
    const ids = [siteId, ...replies.map(reply => reply._id)];
    await siteComments.deleteMany({ _id: { $in: ids } });
    const reactions = await getCollection(REACTIONS);
    await reactions.deleteMany({ yorumId: { $in: ids.map(String) } });
    return { ok: true, deleted: ids.map(String) };
  }

  // Kişi yalnız kendi yorumunun metnini değiştirebilir; yorum "düzenlendi" olarak işaretlenir.
  async function editComment({ videoId, commentId, token, text }) {
    if (!isVideoId(videoId)) return { ok: false, reason: 'INVALID' };
    const siteId = toSiteObjectId(commentId);
    if (!siteId) return { ok: false, reason: 'INVALID' };
    const body = normalizeCommentText(text);
    if (!body) return { ok: false, reason: 'EMPTY' };
    if (body.length > MAX_TEXT_LENGTH) return { ok: false, reason: 'TOO_LONG' };
    const author = await findAuthor(token);
    if (!author) return { ok: false, reason: 'UNAUTHORIZED' };
    const siteComments = await getCollection(SITE_COMMENTS);
    const document = await siteComments.findOne({ _id: siteId, videoId });
    if (!document) return { ok: false, reason: 'NOT_FOUND' };
    if (document.yazarId !== author.yazarId) return { ok: false, reason: 'FORBIDDEN' };
    const editedAt = now();
    await siteComments.updateOne({ _id: siteId }, { $set: { metin: body, duzenlenmeTarihi: editedAt } });
    return { ok: true, text: body, edited: true };
  }

  // Başkasının yorumunu (YouTube ya da site) bildirir. Kişi başına yorum başına tek bildirim tutulur; yeniden
  // bildirim nedeni günceller. Bildirimler yalnız kayıt içindir, yorum otomatik gizlenmez.
  async function reportComment({ videoId, commentId, token, reason = 'diger' }) {
    if (!isVideoId(videoId) || !isCommentId(commentId)) return { ok: false, reason: 'INVALID' };
    const author = await findAuthor(token);
    if (!author) return { ok: false, reason: 'UNAUTHORIZED' };
    const found = await findAnyComment(videoId, commentId);
    if (!found) return { ok: false, reason: 'NOT_FOUND' };
    if (found.source === 'site' && found.document.yazarId === author.yazarId) return { ok: false, reason: 'OWN_COMMENT' };
    const reports = await getCollection(REPORTS);
    await reports.updateOne(
      { yorumId: commentId, yazarId: author.yazarId },
      { $set: { videoId, kaynak: found.source, neden: REPORT_REASONS.has(reason) ? reason : 'diger', tarih: now() } },
      { upsert: true }
    );
    return { ok: true };
  }

  return { createAuthor, createComment, deleteComment, editComment, listComments, renameAuthor, reportComment, setReaction };
}

module.exports = {
  MAX_TEXT_LENGTH,
  createVideoCommentService,
  hashToken,
  normalizeAuthorName,
  normalizeCommentText
};
