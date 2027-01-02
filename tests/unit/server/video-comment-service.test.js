'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ObjectId } = require('mongoose').mongo;

const {
  createVideoCommentService,
  hashToken,
  normalizeAuthorName,
  normalizeCommentText
} = require('../../../src/server/modules/content/video-comment.service');
const { registerVideoCommentRoutes } = require('../../../src/server/modules/content/video-comment.routes');

const VIDEO_ID = '70yiiUQNMj4';
const OTHER_VIDEO_ID = 'abcdefghijk';

function sameValue(left, right) {
  if (left instanceof ObjectId || right instanceof ObjectId) return String(left) === String(right);
  return left === right;
}

function matches(document, filter) {
  return Object.entries(filter).every(([key, condition]) => {
    const value = document[key];
    if (condition && typeof condition === 'object' && !(condition instanceof ObjectId) && !(condition instanceof Date)) {
      if ('$in' in condition) return condition.$in.some(item => sameValue(value, item));
      throw new Error(`Desteklenmeyen koşul: ${JSON.stringify(condition)}`);
    }
    return sameValue(value ?? null, condition);
  });
}

// Servisin kullandığı Mongo işlemlerinin küçük bir bellek içi taklidi.
function createCollection(documents = []) {
  const items = documents.map(document => ({ ...document }));
  return {
    items,
    find(filter = {}) {
      let limit = Infinity;
      return {
        sort() { return this; },
        limit(value) { limit = value; return this; },
        async toArray() { return items.filter(item => matches(item, filter)).slice(0, limit).map(item => ({ ...item })); }
      };
    },
    async findOne(filter) {
      const found = items.find(item => matches(item, filter));
      return found ? { ...found } : null;
    },
    async insertOne(document) {
      const _id = document._id || new ObjectId();
      items.push({ ...document, _id });
      return { insertedId: _id };
    },
    async updateOne(filter, update, options = {}) {
      const found = items.find(item => matches(item, filter));
      if (found) Object.assign(found, update.$set);
      else if (options.upsert) items.push({ _id: new ObjectId(), ...filter, ...update.$set });
    },
    async updateMany(filter, update) {
      items.filter(item => matches(item, filter)).forEach(item => Object.assign(item, update.$set));
    },
    async deleteOne(filter) {
      const index = items.findIndex(item => matches(item, filter));
      if (index >= 0) items.splice(index, 1);
    },
    async deleteMany(filter) {
      for (let index = items.length - 1; index >= 0; index -= 1) {
        if (matches(items[index], filter)) items.splice(index, 1);
      }
    },
    async countDocuments(filter) {
      return items.filter(item => matches(item, filter)).length;
    }
  };
}

function youtubeComment(overrides) {
  return {
    videoId: VIDEO_ID,
    ustYorumId: null,
    begeniSayisi: 0,
    yayinTarihi: new Date('2026-12-01T10:00:00Z'),
    duzenlenmeTarihi: new Date('2026-12-01T10:00:00Z'),
    kanalSahibiMi: false,
    yazarAdi: '@yazar',
    yazarResimUrl: 'https://yt3.ggpht.com/a=s48-c-k-c0x00ffffff-no-rj',
    ...overrides
  };
}

function createDb({ videos, youtube } = {}) {
  const collections = {
    videolar: createCollection(videos || [
      { videoId: VIDEO_ID, yorumSayisi: 688, yorumlarKapali: false },
      { videoId: OTHER_VIDEO_ID, yorumSayisi: 0, yorumlarKapali: true }
    ]),
    video_yorumlari: createCollection(youtube || [
      youtubeComment({ yorumId: 'Ugy_second', sira: 1, metin: 'İkinci', begeniSayisi: 3 }),
      youtubeComment({ yorumId: 'Ugx_first', sira: 0, metin: 'Birinci', begeniSayisi: 1100, yanitSayisi: 33 }),
      youtubeComment({
        yorumId: 'Ugx_first.reply1',
        ustYorumId: 'Ugx_first',
        sira: 0,
        metin: '@yazar katılıyorum',
        kanalSahibiMi: true,
        yayinTarihi: new Date('2026-12-01T12:00:00Z')
      })
    ]),
    video_kullanici_yorumlari: createCollection(),
    video_yorum_begenileri: createCollection(),
    video_yorum_yazarlari: createCollection(),
    video_yorum_bildirimleri: createCollection()
  };
  let tick = 0;
  const service = createVideoCommentService({
    getCollection: async name => collections[name],
    now: () => new Date(Date.UTC(2026, 11, 3, 12, 0, tick++))
  });
  return { collections, service };
}

test('yorum metni ve takma ad normalize edilir', () => {
  assert.equal(normalizeCommentText('  merhaba \r\n\r\n\r\n\r\ndünya  '), 'merhaba\n\ndünya');
  assert.equal(normalizeCommentText(42), '');
  assert.equal(normalizeAuthorName('  Ali   Kaya '), 'Ali Kaya');
  assert.equal(normalizeAuthorName('a'), null);
  assert.equal(normalizeAuthorName('-ali'), null);
  assert.equal(normalizeAuthorName('ali<script>'), null);
  assert.equal(normalizeAuthorName('x'.repeat(31)), null);
});

test('YouTube yorumları sırasıyla listelenir, yanıtlar gömülür, sayı site yorumlarını da içerir', async () => {
  const { service } = createDb();
  const result = await service.listComments(VIDEO_ID);
  assert.equal(result.found, true);
  assert.equal(result.count, 688);
  assert.equal(result.disabled, false);
  assert.deepEqual(result.comments.map(comment => comment.id), ['Ugx_first', 'Ugy_second']);
  const [first] = result.comments;
  assert.equal(first.likes, 1100);
  assert.equal(first.replyCount, 33);
  assert.equal(first.moreOnYoutube, true);
  assert.equal(first.authorImage, 'https://yt3.ggpht.com/a=s88-c-k-c0x00ffffff-no-rj');
  assert.equal(first.replies.length, 1);
  assert.equal(first.replies[0].isChannelOwner, true);
  assert.equal(first.myReaction, 0);

  assert.equal(await service.listComments('../x'), null);
  assert.deepEqual(await service.listComments('yokyokyokyo'), { found: false });
});

test('ad verilmezse yazara varsayılan "Okur 1234" adı atanır', async () => {
  const { service } = createDb();
  const unnamed = await service.createComment({ videoId: VIDEO_ID, text: 'Selam' });
  assert.equal(unnamed.ok, true);
  assert.match(unnamed.author.name, /^Okur \d{4}$/);
  assert.equal(unnamed.comment.authorName, unnamed.author.name);
});

test('ilk yorum yeni yazar oluşturur; token yalnız özetiyle saklanır', async () => {
  const { collections, service } = createDb();
  const created = await service.createComment({ videoId: VIDEO_ID, text: '  Selam  ', name: 'Ayşe' });
  assert.equal(created.ok, true);
  assert.equal(created.comment.text, 'Selam');
  assert.equal(created.comment.authorName, 'Ayşe');
  assert.equal(created.comment.source, 'site');
  assert.match(created.author.token, /^[\w-]{43}$/);
  assert.equal(created.author.id, created.comment.authorId);

  const author = collections.video_yorum_yazarlari.items.find(item => item.tokenHash === hashToken(created.author.token));
  assert.ok(author);
  assert.ok(!JSON.stringify(author).includes(created.author.token));

  const second = await service.createComment({ videoId: VIDEO_ID, text: 'Tekrar', token: created.author.token });
  assert.equal(second.ok, true);
  assert.equal(second.author, null);
  assert.equal(collections.video_yorum_yazarlari.items.length, 1);

  const list = await service.listComments(VIDEO_ID);
  assert.equal(list.count, 690);
  assert.deepEqual(list.comments.slice(2).map(comment => comment.text), ['Tekrar', 'Selam']);
});

test('yanıt yalnız aynı videodaki üst yoruma bağlanır', async () => {
  const { service } = createDb();
  const author = await service.createComment({ videoId: VIDEO_ID, text: 'Üst', name: 'Ali' });
  const token = author.author.token;

  const toYoutube = await service.createComment({ videoId: VIDEO_ID, text: 'Yanıt', parentId: 'Ugx_first', token });
  assert.equal(toYoutube.ok, true);
  assert.equal(toYoutube.comment.parentId, 'Ugx_first');

  const toSite = await service.createComment({ videoId: VIDEO_ID, text: 'Site yanıtı', parentId: author.comment.id, token });
  assert.equal(toSite.comment.parentId, author.comment.id);

  assert.deepEqual(
    await service.createComment({ videoId: VIDEO_ID, text: 'x', parentId: 'Ugx_first.reply1', token }),
    { ok: false, reason: 'PARENT_NOT_FOUND' }
  );
  assert.deepEqual(
    await service.createComment({ videoId: VIDEO_ID, text: 'x', parentId: 'yok', token }),
    { ok: false, reason: 'PARENT_NOT_FOUND' }
  );

  const list = await service.listComments(VIDEO_ID);
  const first = list.comments.find(comment => comment.id === 'Ugx_first');
  assert.deepEqual(first.replies.map(reply => reply.text), ['@yazar katılıyorum', 'Yanıt']);
  assert.equal(first.replyCount, 34);
  const own = list.comments.find(comment => comment.id === author.comment.id);
  assert.equal(own.replyCount, 1);
  assert.equal(own.moreOnYoutube, false);
});

test('üst YouTube yorumu silinmiş yanıt üst seviyede "@ad" ile gösterilir', async () => {
  const { collections, service } = createDb();
  const created = await service.createComment({ videoId: VIDEO_ID, text: 'Yanıt', parentId: 'Ugy_second', name: 'Ali' });
  assert.equal(created.ok, true);
  collections.video_yorumlari.items.splice(0, 1);
  const list = await service.listComments(VIDEO_ID);
  const orphan = list.comments.find(comment => comment.id === created.comment.id);
  assert.equal(orphan.parentId, null);
  assert.equal(orphan.replyTo, '@yazar');
});

test('geçersiz istekler ve kapalı yorumlar reddedilir', async () => {
  const { service } = createDb();
  assert.equal((await service.createComment({ videoId: VIDEO_ID, text: '   ', name: 'Ali' })).reason, 'EMPTY');
  assert.equal((await service.createComment({ videoId: VIDEO_ID, text: 'x'.repeat(1001), name: 'Ali' })).reason, 'TOO_LONG');
  assert.equal((await service.createComment({ videoId: VIDEO_ID, text: 'x', name: '!' })).reason, 'INVALID_NAME');
  assert.equal((await service.createComment({ videoId: OTHER_VIDEO_ID, text: 'x', name: 'Ali' })).reason, 'DISABLED');
  assert.equal((await service.createComment({ videoId: 'yokyokyokyo', text: 'x', name: 'Ali' })).reason, 'NOT_FOUND');
  assert.equal((await service.createComment({ videoId: VIDEO_ID, text: 'x', token: 'a'.repeat(43) })).reason, 'UNAUTHORIZED');
});

test('tepkiler yazar başına tektir; beğeni sayısı belgedeki sayıya eklenir', async () => {
  const { service } = createDb();
  const { author } = await service.createAuthor();
  assert.match(author.name, /^Okur \d{4}$/);
  const other = (await service.createAuthor()).author;

  assert.deepEqual(
    await service.setReaction({ videoId: VIDEO_ID, commentId: 'Ugy_second', token: author.token, value: 1 }),
    { ok: true, likes: 4, myReaction: 1 }
  );
  assert.equal((await service.setReaction({ videoId: VIDEO_ID, commentId: 'Ugy_second', token: author.token, value: 1 })).likes, 4);
  assert.equal((await service.setReaction({ videoId: VIDEO_ID, commentId: 'Ugy_second', token: other.token, value: 1 })).likes, 5);
  assert.equal((await service.setReaction({ videoId: VIDEO_ID, commentId: 'Ugy_second', token: author.token, value: -1 })).likes, 4);

  const list = await service.listComments(VIDEO_ID, { token: author.token });
  const second = list.comments.find(comment => comment.id === 'Ugy_second');
  assert.equal(second.likes, 4);
  assert.equal(second.myReaction, -1);

  assert.equal((await service.setReaction({ videoId: VIDEO_ID, commentId: 'Ugy_second', token: author.token, value: 0 })).myReaction, 0);
  assert.equal((await service.setReaction({ videoId: VIDEO_ID, commentId: 'Ugy_second', token: author.token, value: 2 })).reason, 'INVALID');
  assert.equal((await service.setReaction({ videoId: OTHER_VIDEO_ID, commentId: 'Ugy_second', token: author.token, value: 1 })).reason, 'NOT_FOUND');
  assert.equal((await service.setReaction({ videoId: VIDEO_ID, commentId: 'Ugy_second', token: 'x', value: 1 })).reason, 'UNAUTHORIZED');

  // Beğeniyle oluşan yazarın varsayılan adı vardır; kimliği değişmez, yorum onun adıyla çıkar.
  assert.match(author.name, /^Okur \d{4}$/);
  const posted = await service.createComment({ videoId: VIDEO_ID, text: 'x', token: author.token });
  assert.equal(posted.ok, true);
  assert.equal(posted.comment.authorName, author.name);
});

test('kişi yalnız kendi yorumunu siler; yanıtlar ve tepkiler de silinir', async () => {
  const { collections, service } = createDb();
  const mine = await service.createComment({ videoId: VIDEO_ID, text: 'Benim', name: 'Ali' });
  const theirs = await service.createComment({ videoId: VIDEO_ID, text: 'Onun', name: 'Veli' });
  const reply = await service.createComment({ videoId: VIDEO_ID, text: 'Yanıt', parentId: mine.comment.id, token: theirs.author.token });
  await service.setReaction({ videoId: VIDEO_ID, commentId: mine.comment.id, token: theirs.author.token, value: 1 });

  assert.equal((await service.deleteComment({ videoId: VIDEO_ID, commentId: theirs.comment.id, token: mine.author.token })).reason, 'FORBIDDEN');
  assert.equal((await service.deleteComment({ videoId: VIDEO_ID, commentId: 'Ugx_first', token: mine.author.token })).reason, 'INVALID');
  assert.equal((await service.deleteComment({ videoId: VIDEO_ID, commentId: mine.comment.id, token: 'yok' })).reason, 'UNAUTHORIZED');

  const deleted = await service.deleteComment({ videoId: VIDEO_ID, commentId: mine.comment.id, token: mine.author.token });
  assert.deepEqual(deleted, { ok: true, deleted: [mine.comment.id, reply.comment.id] });
  assert.deepEqual(collections.video_kullanici_yorumlari.items.map(item => item.metin), ['Onun']);
  assert.equal(collections.video_yorum_begenileri.items.length, 0);
});

test('kişi yalnız kendi yorumunu düzenler; yorum düzenlendi olarak işaretlenir', async () => {
  const { service } = createDb();
  const mine = await service.createComment({ videoId: VIDEO_ID, text: 'Eski', name: 'Ali' });
  const theirs = await service.createComment({ videoId: VIDEO_ID, text: 'Onun', name: 'Veli' });

  assert.equal((await service.editComment({ videoId: VIDEO_ID, commentId: theirs.comment.id, token: mine.author.token, text: 'Ele geçirdim' })).reason, 'FORBIDDEN');
  assert.equal((await service.editComment({ videoId: VIDEO_ID, commentId: mine.comment.id, token: mine.author.token, text: '  ' })).reason, 'EMPTY');
  assert.equal((await service.editComment({ videoId: VIDEO_ID, commentId: mine.comment.id, token: mine.author.token, text: 'x'.repeat(1001) })).reason, 'TOO_LONG');
  assert.equal((await service.editComment({ videoId: VIDEO_ID, commentId: 'Ugx_first', token: mine.author.token, text: 'Yeni' })).reason, 'INVALID');
  assert.equal((await service.editComment({ videoId: VIDEO_ID, commentId: mine.comment.id, token: 'yok', text: 'Yeni' })).reason, 'UNAUTHORIZED');

  assert.deepEqual(await service.editComment({ videoId: VIDEO_ID, commentId: mine.comment.id, token: mine.author.token, text: ' Yeni metin ' }), {
    ok: true,
    text: 'Yeni metin',
    edited: true
  });
  const list = await service.listComments(VIDEO_ID);
  const edited = list.comments.find(comment => comment.id === mine.comment.id);
  assert.equal(edited.text, 'Yeni metin');
  assert.equal(edited.edited, true);
  assert.equal(list.comments.find(comment => comment.id === theirs.comment.id).edited, false);
});

test('kişi başkasının yorumunu bildirir; kendi yorumunu bildiremez ve bildirim tekrarlanmaz', async () => {
  const { collections, service } = createDb();
  const mine = await service.createComment({ videoId: VIDEO_ID, text: 'Benim', name: 'Ali' });
  const theirs = await service.createComment({ videoId: VIDEO_ID, text: 'Onun', name: 'Veli' });
  const { token } = mine.author;

  assert.equal((await service.reportComment({ videoId: VIDEO_ID, commentId: mine.comment.id, token })).reason, 'OWN_COMMENT');
  assert.equal((await service.reportComment({ videoId: VIDEO_ID, commentId: theirs.comment.id, token: 'yok' })).reason, 'UNAUTHORIZED');
  assert.equal((await service.reportComment({ videoId: VIDEO_ID, commentId: 'yok-yorum', token })).reason, 'NOT_FOUND');

  assert.deepEqual(await service.reportComment({ videoId: VIDEO_ID, commentId: theirs.comment.id, token, reason: 'spam' }), { ok: true });
  assert.deepEqual(await service.reportComment({ videoId: VIDEO_ID, commentId: 'Ugx_first', token, reason: 'geçersiz-neden' }), { ok: true });
  await service.reportComment({ videoId: VIDEO_ID, commentId: theirs.comment.id, token, reason: 'taciz' });

  const reports = collections.video_yorum_bildirimleri.items;
  assert.equal(reports.length, 2);
  assert.deepEqual(reports.map(item => [item.kaynak, item.neden]), [['site', 'taciz'], ['youtube', 'diger']]);
});

test('yöneticinin gizlediği yorum yanıtlarıyla birlikte listelenmez', async () => {
  const { collections, service } = createDb();
  const site = await service.createComment({ videoId: VIDEO_ID, text: 'Site yorumu', name: 'Ali' });
  await service.createComment({ videoId: VIDEO_ID, text: 'Yanıt', name: 'Veli', parentId: 'Ugx_first' });
  const before = await service.listComments(VIDEO_ID);
  collections.video_yorum_bildirimleri.items.push(
    { yorumId: 'Ugx_first', videoId: VIDEO_ID, gizli: true },
    { yorumId: site.comment.id, videoId: VIDEO_ID, gizli: true },
    { yorumId: 'Ugy_second', videoId: VIDEO_ID, gizli: false }
  );
  const after = await service.listComments(VIDEO_ID);
  assert.deepEqual(after.comments.map(comment => comment.id), ['Ugy_second']);
  assert.equal(before.count - after.count, 2);
});

test('ad değişince yazarın eski yorumlarındaki ad da güncellenir', async () => {
  const { service } = createDb();
  const created = await service.createComment({ videoId: VIDEO_ID, text: 'Selam', name: 'Ali' });
  assert.deepEqual(await service.renameAuthor({ token: created.author.token, name: 'Ali Kaya' }), {
    ok: true,
    author: { id: created.author.id, name: 'Ali Kaya' }
  });
  const list = await service.listComments(VIDEO_ID);
  assert.equal(list.comments.find(comment => comment.id === created.comment.id).authorName, 'Ali Kaya');
  assert.equal((await service.renameAuthor({ token: created.author.token, name: '' })).reason, 'INVALID_NAME');
});

function createFakeApp() {
  const routes = [];
  const add = method => (routePath, ...handlers) => routes.push({ method, path: routePath, handler: handlers.at(-1) });
  return { routes, get: add('get'), post: add('post'), put: add('put'), delete: add('delete') };
}

function createResponse() {
  return {
    body: null,
    headers: {},
    statusCode: 200,
    json(body) { this.body = body; return this; },
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; }
  };
}

async function callRoute(service, method, routePath, req) {
  const app = createFakeApp();
  registerVideoCommentRoutes(app, { videoCommentService: service });
  const route = app.routes.find(item => item.method === method && item.path === routePath);
  const response = createResponse();
  await route.handler({ query: {}, params: {}, headers: {}, body: {}, ...req }, response);
  return response;
}

test('yorum rotaları durum kodlarını verir ve token yalnız başlıktan okunur', async () => {
  const { service } = createDb();
  const list = await callRoute(service, 'get', '/api/videos/:videoId/comments', { params: { videoId: VIDEO_ID } });
  assert.equal(list.statusCode, 200);
  assert.equal(list.headers['Cache-Control'], 'no-store');
  assert.equal(list.body.comments.length, 2);
  assert.equal('found' in list.body, false);

  const missing = await callRoute(service, 'get', '/api/videos/:videoId/comments', { params: { videoId: 'yokyokyokyo' } });
  assert.equal(missing.statusCode, 404);

  const created = await callRoute(service, 'post', '/api/videos/:videoId/comments', {
    params: { videoId: VIDEO_ID },
    body: { text: 'Merhaba', name: 'Ali' }
  });
  assert.equal(created.statusCode, 201);
  assert.equal(created.body.success, true);
  const { token } = created.body.author;

  const bodyToken = await callRoute(service, 'put', '/api/videos/:videoId/comments/:commentId/reaction', {
    params: { videoId: VIDEO_ID, commentId: 'Ugx_first' },
    body: { value: 1, token }
  });
  assert.equal(bodyToken.statusCode, 401);

  const reacted = await callRoute(service, 'put', '/api/videos/:videoId/comments/:commentId/reaction', {
    params: { videoId: VIDEO_ID, commentId: 'Ugx_first' },
    headers: { 'x-comment-token': token },
    body: { value: 1 }
  });
  assert.equal(reacted.statusCode, 200);
  assert.equal(reacted.body.likes, 1101);

  const disabled = await callRoute(service, 'post', '/api/videos/:videoId/comments', {
    params: { videoId: OTHER_VIDEO_ID },
    headers: { 'x-comment-token': token },
    body: { text: 'x' }
  });
  assert.equal(disabled.statusCode, 403);
  assert.equal(disabled.body.message, 'Bu videoda yorumlar kapalı');

  const removed = await callRoute(service, 'delete', '/api/videos/:videoId/comments/:commentId', {
    params: { videoId: VIDEO_ID, commentId: created.body.comment.id },
    headers: { 'x-comment-token': token }
  });
  assert.equal(removed.statusCode, 200);

  const author = await callRoute(service, 'post', '/api/video-comments/author', {});
  assert.equal(author.statusCode, 201);
  const renamed = await callRoute(service, 'put', '/api/video-comments/author', {
    headers: { 'x-comment-token': author.body.author.token },
    body: { name: 'Yeni Ad' }
  });
  assert.equal(renamed.body.author.name, 'Yeni Ad');
});

test('veritabanı hazır değilse yorum rotaları 503 döner', async () => {
  const service = createVideoCommentService({
    getCollection: async () => {
      throw new Error('DB not ready in time');
    }
  });
  const response = await callRoute(service, 'get', '/api/videos/:videoId/comments', { params: { videoId: VIDEO_ID } });
  assert.equal(response.statusCode, 503);
});
