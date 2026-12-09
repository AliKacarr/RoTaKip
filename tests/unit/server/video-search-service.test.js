'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  correctQuery,
  createVideoSearchService,
  editDistance,
  normalizeSearchQuery,
  normalizeSearchType
} = require('../../../src/server/modules/content/video-search.service');
const { registerVideoRoutes } = require('../../../src/server/modules/content/video.routes');

const CHANNEL_A = 'UCaaaaaaaaaaaaaaaaaaaaaa';
const CHANNEL_B = 'UCbbbbbbbbbbbbbbbbbbbbbb';

let counter = 0;
function video(title, { channel = CHANNEL_A, channelName = 'Mutfak Sırları', type = 'video', views = 100, daysAgo = 1 } = {}) {
  counter += 1;
  return {
    videoId: `vid${String(counter).padStart(8, '0')}`,
    baslik: title,
    kanalId: channel,
    kanalAdi: channelName,
    sureSaniye: type === 'shorts' ? 40 : 600,
    izlenmeSayisi: views,
    videoTuru: type,
    yuklenmeTarihi: new Date(Date.UTC(2026, 10, 30) - daysAgo * 86400000)
  };
}

// Servis dizin için find().sort().limit().toArray() ve find().toArray(), sonuç alıntıları için `videoId: { $in }`
// süzgeçli find().toArray() kullanır; dizin süzgeçleri kayıtlarda zaten sağlanır.
function createFakeDb(videos, channels) {
  const calls = { videoFinds: 0 };
  const sorted = videos.slice().sort((left, right) => right.yuklenmeTarihi - left.yuklenmeTarihi);
  const collections = {
    videolar: {
      find(filter) {
        const ids = filter?.videoId?.$in;
        if (ids) {
          const documents = sorted
            .filter(item => ids.includes(item.videoId))
            .map(item => ({ videoId: item.videoId, aciklama: DESCRIPTIONS[item.baslik] }));
          return { toArray: async () => documents };
        }
        calls.videoFinds += 1;
        return { sort: () => ({ limit: () => ({ toArray: async () => sorted }) }) };
      }
    },
    video_channels: {
      find() {
        return { toArray: async () => channels };
      }
    }
  };
  return { calls, getCollection: async name => collections[name] };
}

const DESCRIPTIONS = {
  'Daha 17 | 29. Bölüm Fragmanı': 'Daha 17 dizisinin yeni bölüm fragmanı yayında.',
  'Hindistan Cevizi Yağı Faydaları': 'Bu videoda uzun bir giriş yapıyoruz ve konuyu anlatıyoruz. Sonra hindistan cevizi yağının cilde, saça ve sağlığa faydalarını tek tek sıralıyoruz; izlediğiniz için teşekkürler ve abone olmayı unutmayın.'
};

const VIDEOS = [
  video('Hindistan Cevizi Nasıl Kırılır? En Kolay Yöntem', { views: 50000 }),
  video('Evde Hindistan Cevizi Nasıl Kırılır', { views: 2000 }),
  video('Hindistan Cevizi Yağı Faydaları', { views: 900 }),
  video('Hindistan cevizi kırma #shorts', { type: 'shorts', views: 7000 }),
  video('Ejder Meyvesi Nasıl Kesilir Nasıl Yenir', { views: 300 }),
  video('Daha 17 | 29. Bölüm Fragmanı', { channel: CHANNEL_B, channelName: 'Daha 17', views: 6600000 }),
  video('Daha 17 | 28. Bölüm', { channel: CHANNEL_B, channelName: 'Daha 17', views: 3000000, daysAgo: 8 })
];
const CHANNELS = [
  { kanalId: CHANNEL_A, kanalAdi: 'Mutfak Sırları', kanalHandle: 'mutfaksirlari', kanalLogoUrl: 'https://yt3.ggpht.com/a=s800-c', aboneSayisi: 1200 },
  { kanalId: CHANNEL_B, kanalAdi: 'Daha 17', kanalHandle: '@DahaOnYediDizisi', kanalLogoUrl: '', aboneSayisi: 2980000 }
];

function createService(options = {}) {
  const db = createFakeDb(VIDEOS, CHANNELS);
  return { db, service: createVideoSearchService({ getCollection: db.getCollection, youtubeApiKey: '', ...options }) };
}

test('arama sorgusu ve türü doğrulanır', () => {
  assert.equal(normalizeSearchQuery({ $ne: 'x' }), null);
  assert.equal(normalizeSearchQuery('  çatı   katı  '), 'çatı katı');
  assert.equal(normalizeSearchQuery('a'.repeat(300)).length, 100);
  assert.equal(normalizeSearchType(undefined), 'tumu');
  assert.equal(normalizeSearchType('shorts'), 'shorts');
  assert.equal(normalizeSearchType('yeni'), 'yeni');
  assert.equal(normalizeSearchType('canli'), null);
});

test('arama Türkçe harfleri yok sayar ve en iyi eşleşmeyi önce verir', async () => {
  const { service } = createService();
  const result = await service.search({ q: 'HİNDİSTAN cevizi nasil kirilir' });
  assert.equal(result.videos[0].title, 'Hindistan Cevizi Nasıl Kırılır? En Kolay Yöntem');
  assert.ok(result.videos.every(item => item.type === 'video'));
  // "Tümü" ilk sayfada Shorts rafını da getirir.
  assert.deepEqual(result.shorts.map(item => item.title), ['Hindistan cevizi kırma #shorts']);
  assert.equal(result.correction, null);
});

test('Shorts türü yalnız Shorts döner; sayfalama offset ile yapılır', async () => {
  const { service } = createService();
  const shorts = await service.search({ q: 'hindistan', type: 'shorts' });
  assert.deepEqual(shorts.videos.map(item => item.type), ['shorts']);
  assert.deepEqual(shorts.shorts, []);
  assert.equal(shorts.channel, null);

  const first = await service.search({ q: 'hindistan', type: 'video', limit: 2 });
  assert.equal(first.videos.length, 2);
  assert.equal(first.hasMore, true);
  assert.equal(first.nextOffset, 2);
  // Alakası yüksek üç video bittikten sonra liste, aynı kanalın diğer videolarıyla (düşük alakayla) devam eder.
  const second = await service.search({ q: 'hindistan', type: 'video', limit: 2, offset: 2 });
  assert.deepEqual(second.videos.map(item => item.title), ['Hindistan Cevizi Yağı Faydaları', 'Ejder Meyvesi Nasıl Kesilir Nasıl Yenir']);
  assert.equal(second.hasMore, false);
  assert.equal(second.channel, null);
});

test('sonuçlar sona doğru alaka azalarak sürer: kısmi eşleşme, yakın yazım, aynı kanal', async () => {
  const { service } = createService();
  const result = await service.search({ q: 'hindistan cevizi kırılır', type: 'video' });
  // Üç sözcükten ikisi yetmez: "Yağı Faydaları" başlığı yalnız iki sözcüğü içerir ve kısmi eşleşme olarak sonra gelir.
  assert.equal(result.videos[0].title, 'Hindistan Cevizi Nasıl Kırılır? En Kolay Yöntem');
  assert.ok(result.videos.some(item => item.title === 'Ejder Meyvesi Nasıl Kesilir Nasıl Yenir'));
  assert.equal(result.hasMore, false);
  // Yakın yazım: "hindistam" düzeltilmese bile (exact) benzer sözcük içeren videolar listenin sonuna eklenir.
  const exact = await service.search({ q: 'hindistam', type: 'video', exact: true });
  assert.ok(exact.videos.some(item => item.title.startsWith('Hindistan Cevizi')));
});

test('Son yüklenenler türü sonuçları tarihe göre dizer; sonuçlara açıklamadan alıntı eklenir', async () => {
  const { service } = createService();
  const result = await service.search({ q: 'daha 17', type: 'yeni' });
  assert.deepEqual(result.videos.slice(0, 2).map(item => item.title), ['Daha 17 | 29. Bölüm Fragmanı', 'Daha 17 | 28. Bölüm']);
  assert.equal(result.channel, null);
  const withSnippet = await service.search({ q: 'hindistan cevizi yağı', type: 'video' });
  const found = withSnippet.videos.find(item => item.title === 'Hindistan Cevizi Yağı Faydaları');
  assert.ok(found.snippet.length <= 170);
  assert.ok(found.snippet.toLowerCase().startsWith(DESCRIPTIONS[found.title].slice(0, 20).toLowerCase()));
});

test('sonuç sonu için kanalın en yeni Shorts rafı: eşleşen kanalın, yoksa en üst sonucun kanalının', async () => {
  const { service } = createService();
  const result = await service.search({ q: 'hindistan cevizi' });
  assert.equal(result.channelShorts.channelId, CHANNEL_A);
  assert.equal(result.channelShorts.channelName, 'Mutfak Sırları');
  assert.deepEqual(result.channelShorts.videos.map(item => item.title), ['Hindistan cevizi kırma #shorts']);
  // Shorts türünde raf yoktur; Shorts'u olmayan kanal için de null döner.
  assert.equal((await service.search({ q: 'hindistan', type: 'shorts' })).channelShorts, null);
  assert.equal((await service.search({ q: 'daha 17' })).channelShorts, null);
});

test('"Tümü" her sayfaya sıradaki 4 Shorts rafını ekler', async () => {
  const many = [
    ...Array.from({ length: 6 }, (_, index) => video(`Ağaç dikimi ${index}`, { views: 1000 - index })),
    ...Array.from({ length: 9 }, (_, index) => video(`Ağaç budama kısa ${index}`, { type: 'shorts', views: 500 - index }))
  ];
  const db = createFakeDb(many, CHANNELS);
  const service = createVideoSearchService({ getCollection: db.getCollection, youtubeApiKey: '' });
  const first = await service.search({ q: 'ağaç', limit: 3 });
  const second = await service.search({ q: 'ağaç', limit: 3, offset: 3 });
  const third = await service.search({ q: 'ağaç', limit: 3, offset: 6 });
  assert.deepEqual([first.shorts.length, second.shorts.length, third.shorts.length], [4, 4, 1]);
  const ids = [...first.shorts, ...second.shorts, ...third.shorts].map(item => item.id);
  assert.equal(new Set(ids).size, 9);
});

test('kanal adıyla aramada kanal kartı ve kanalın en yeni videoları gelir', async () => {
  const { service } = createService();
  const result = await service.search({ q: 'daha 17' });
  assert.equal(result.channel.id, CHANNEL_B);
  assert.equal(result.channel.handle, '@DahaOnYediDizisi');
  assert.equal(result.channel.videoCount, 2);
  // Kanalın en yeni videolarına da açıklama alıntısı eklenir.
  assert.equal(result.channel.latest[0].snippet, 'Daha 17 dizisinin yeni bölüm fragmanı yayında.');
  assert.deepEqual(result.channel.latest.map(item => item.title), ['Daha 17 | 29. Bölüm Fragmanı', 'Daha 17 | 28. Bölüm']);
});

test('kanal kartındaki açıklama YouTube API ile alınır, önbelleğe alınır; hata ya da anahtar yoksa boş kalır', async () => {
  let requests = 0;
  const fetchImpl = async url => {
    requests += 1;
    assert.match(String(url), new RegExp(`id=${CHANNEL_B}&key=anahtar`));
    return { ok: true, json: async () => ({ items: [{ snippet: { description: '  Dizi  kanalı  ' } }] }) };
  };
  const { service } = createService({ youtubeApiKey: 'anahtar', fetchImpl });
  assert.equal((await service.search({ q: 'daha 17' })).channel.description, 'Dizi kanalı');
  await service.search({ q: 'daha 17', exact: true });
  assert.equal(requests, 1);

  const failing = createService({ youtubeApiKey: 'anahtar', fetchImpl: async () => { throw new Error('ağ yok'); } });
  assert.equal((await failing.service.search({ q: 'daha 17' })).channel.description, '');
  assert.equal((await createService().service.search({ q: 'daha 17' })).channel.description, '');
});

test('önerilmeyen kanallar sonuçlarda ve önerilerde yer almaz', async () => {
  const { service } = createService();
  const result = await service.search({ q: 'daha 17', exclude: CHANNEL_B });
  assert.equal(result.total, 0);
  assert.equal(result.channel, null);
  const suggestions = await service.suggest({ q: 'daha', exclude: CHANNEL_B });
  assert.deepEqual(suggestions.suggestions, []);
});

test('sonuç yoksa yazım düzeltilerek aranır; "Bunu arayın" (exact) düzeltmeyi kapatır', async () => {
  const { service } = createService();
  const corrected = await service.search({ q: 'hindstan cevizi' });
  assert.deepEqual(corrected.correction, { query: 'hindistan cevizi', applied: true });
  assert.equal(corrected.searchedQuery, 'hindistan cevizi');
  assert.ok(corrected.videos.length > 0);

  const exact = await service.search({ q: 'hindstan cevizi', exact: true });
  assert.equal(exact.correction, null);
  assert.ok(exact.videos.length <= corrected.videos.length);
});

test('yazım düzeltmesi Türkçe harfli biçimi önerir, bilinen sözcüklere dokunmaz', () => {
  const vocabulary = new Map([
    ['kirilir', { count: 3, form: 'kırılır' }],
    ['hindistan', { count: 4, form: 'hindistan' }],
    ['cevizi', { count: 4, form: 'cevizi' }]
  ]);
  assert.equal(correctQuery(vocabulary, 'hindistan cevizi kirlir'), 'hindistan cevizi kırılır');
  assert.equal(correctQuery(vocabulary, 'hindistan cevizi'), null);
  assert.equal(editDistance('kirlir', 'kirilir', 2), 1);
  assert.equal(editDistance('ab', 'ba', 1), 1);
});

test('öneriler sorguyu başlıklardaki ifadelerle tamamlar; kanal adları önce gelir', async () => {
  const { service } = createService();
  const { suggestions } = await service.suggest({ q: 'hindistan' });
  const texts = suggestions.map(item => item.text);
  assert.ok(texts.includes('hindistan cevizi'));
  assert.ok(texts.includes('hindistan cevizi nasıl'));
  assert.ok(texts.includes('evde hindistan'));
  assert.ok(texts.every(text => text === text.toLocaleLowerCase('tr')));
  assert.ok(!texts.includes('hindistan'));

  const channel = await service.suggest({ q: 'dah' });
  assert.equal(channel.suggestions[0].text, 'daha 17');
});

test('arama dizini önbelleğe alınır; süresi dolunca eski kopyayla yanıt verilip arka planda yenilenir', async () => {
  let time = 0;
  const { db, service } = createService({ now: () => time, corpusTtlMs: 1000 });
  await service.search({ q: 'hindistan' });
  await service.suggest({ q: 'hind' });
  assert.equal(db.calls.videoFinds, 1);
  time = 5000;
  const stale = await service.search({ q: 'ejder' });
  assert.equal(stale.videos[0].title, 'Ejder Meyvesi Nasıl Kesilir Nasıl Yenir');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(db.calls.videoFinds, 2);
});

test('arama uçları /api/videos/:videoId rotasından önce kayıtlıdır ve geçersiz isteğe 400 verir', async () => {
  const routes = [];
  const app = { get: (path, handler) => routes.push({ path, handler }) };
  const { service } = createService();
  registerVideoRoutes(app, { videoService: {}, videoSearchService: service });
  const paths = routes.map(route => route.path);
  assert.ok(paths.indexOf('/api/videos/search') < paths.indexOf('/api/videos/:videoId'));
  assert.ok(paths.indexOf('/api/videos/search/suggest') < paths.indexOf('/api/videos/:videoId'));

  const call = async (path, query) => {
    const response = { statusCode: 200, headers: {}, body: null };
    const res = {
      setHeader: (name, value) => { response.headers[name] = value; },
      status(code) { response.statusCode = code; return this; },
      json(body) { response.body = body; return this; }
    };
    await routes.find(route => route.path === path).handler({ query }, res);
    return response;
  };
  const bad = await call('/api/videos/search', { q: 'x', type: 'canli' });
  assert.equal(bad.statusCode, 400);
  const ok = await call('/api/videos/search', { q: 'ejder' });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.body.success, true);
  assert.equal(ok.body.videos[0].title, 'Ejder Meyvesi Nasıl Kesilir Nasıl Yenir');
  const suggest = await call('/api/videos/search/suggest', { q: 'ejder' });
  assert.equal(suggest.body.success, true);
});
