'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  createPodcastReader,
  episodeIdFrom,
  episodesFromState,
  parsePageState,
  parseTitle
} = require('../../../src/server/integrations/spotify/podcast-reader');
const { schedulePodcastRefresh, stopSchedulers } = require('../../../src/server/jobs/schedulers');
const { PODCAST_COLLECTION, createPodcastService, mergeEpisodes, missingNumbers } = require('../../../src/server/modules/inspiration/podcast.service');

const DAY_MS = 24 * 60 * 60 * 1000;
const START = Date.parse('2026-12-25T01:30:00Z');
const episode = (no, baslik = `Bölüm ${no}`) => ({ no, videoId: String(no).padStart(22, 'x'), baslik, sureSaniye: 60 });

// Siteyle yayınlanan dosya geçici klasörde, `podcastler` koleksiyonu bellektedir.
function setup(t, { fileItems = [episode(1), episode(2)], guncelleme = '2026-12-24' } = {}) {
  const publicPath = fs.mkdtempSync(path.join(os.tmpdir(), 'rotakip-podcast-'));
  t.after(() => fs.rmSync(publicPath, { recursive: true, force: true }));
  const writeFile = (items, date) => fs.writeFileSync(path.join(publicPath, 'podcast.json'), JSON.stringify({
    guncelleme: date,
    seriler: { podcast: { kanalAdi: 'Ateizm Fikrine Cevaplar', items } }
  }));
  writeFile(fileItems, guncelleme);
  const context = { now: START, stored: null, databaseDown: false, reads: 0, latest: [], writeFile };
  const collection = {
    findOne: async () => context.stored,
    updateOne: async (filter, update, options) => {
      assert.equal(options.upsert, true);
      context.stored = { ...filter, ...context.stored, ...update.$set };
    }
  };
  context.service = createPodcastService({
    publicPath,
    now: () => context.now,
    getCollection: async name => {
      if (context.databaseDown) throw new Error('DB not ready in time');
      assert.equal(name, PODCAST_COLLECTION);
      return collection;
    },
    readLatestEpisodes: async () => {
      context.reads += 1;
      if (context.latest instanceof Error) throw context.latest;
      return context.latest;
    }
  });
  context.titles = async () => (await context.service.getTefekkurPodcast()).items.map(item => item.baslik);
  return context;
}

test('spotify okuyucusu: başlık çözülür, yalnız yazımı düzeltilir', () => {
  assert.deepEqual(parseTitle('5. Bölüm - Toprak Allah mı Diyor ?'), { no: 5, baslik: 'Toprak Allah mı Diyor?' });
  assert.deepEqual(parseTitle('41. Bölüm - İncil Hz.Muhammed\'den mi Bahsediyor?'), { no: 41, baslik: 'İncil Hz. Muhammed\'den mi Bahsediyor?' });
  assert.equal(parseTitle('13. Bölüm - Kuran’ın Biyoloji Bilgisi').baslik, 'Kur\'an\'ın Biyoloji Bilgisi');
  assert.equal(parseTitle('Tanıtım'), null);
  assert.equal(episodeIdFrom('https://open.spotify.com/episode/3Xq3D65nIQr9yr7NfIXNGl?si=abc'), '3Xq3D65nIQr9yr7NfIXNGl');
  assert.equal(episodeIdFrom('https://open.spotify.com/show/1QIENVd5g588MS1eF1ZcKi'), '');
});

test('spotify okuyucusu: yayımlanmamış kayıt ve başka podcast alınmaz', () => {
  const show = 'spotify:show:1QIENVd5g588MS1eF1ZcKi';
  const episode = (id, name, extra = {}) => ({ uri: `spotify:episode:${id.padEnd(22, 'x')}`, name, duration: { totalMilliseconds: 61900 }, playability: { playable: true }, ...extra });
  const state = { entities: { items: {
    [show]: { uri: show, pages: { items: [
      { entity: { data: { __typename: 'RestrictedContent' } } },
      { entity: { data: episode('c', '3. Bölüm - Üç') } },
      { entity: { data: episode('t', 'Tanıtım') } }
    ] } },
    own: episode('b', '2. Bölüm - İki', { showOrAudiobook: { data: { uri: show } } }),
    other: episode('z', '1. Bölüm - Öneri', { showOrAudiobook: { data: { uri: 'spotify:show:baska' } } })
  } } };
  const html = `<script id="initialState" type="text/plain">${Buffer.from(JSON.stringify(state)).toString('base64')}</script>`;
  const incoming = episodesFromState(parsePageState(html));
  assert.deepEqual(incoming.map(item => [item.no, item.baslik, item.sureSaniye]), [[3, 'Üç', 61], [2, 'İki', 61]]);
  assert.throws(() => parsePageState('<html></html>'), /bulunamadı/);
});

test('spotify okuyucusu: geçici hatada yeniden dener, bölüm bulunmayan sayfayı hata sayar', async () => {
  const show = 'spotify:show:1QIENVd5g588MS1eF1ZcKi';
  const page = items => `<script id="initialState" type="text/plain">${Buffer.from(JSON.stringify({ entities: { items: { [show]: { uri: show, pages: { items } } } } })).toString('base64')}</script>`;
  const listed = [{ entity: { data: { uri: `spotify:episode:${'a'.repeat(22)}`, name: '1. Bölüm - Bir', duration: { totalMilliseconds: 5000 } } } }];
  const answers = [{ ok: false, status: 504 }, { ok: true, text: async () => page(listed) }];
  const reader = createPodcastReader({ fetchImpl: async () => answers.shift() });
  assert.deepEqual(await reader.readLatestEpisodes(), [{ no: 1, videoId: 'a'.repeat(22), baslik: 'Bir', sureSaniye: 5 }]);
  await assert.rejects(createPodcastReader({ fetchImpl: async () => ({ ok: true, text: async () => page([]) }) }).readLatestEpisodes(), /bölüm bulunamadı/);
  await assert.rejects(createPodcastReader({ fetchImpl: async () => ({ ok: false, status: 504 }) }).readLatestEpisodes(), /HTTP 504/);
});

test('podcast bölümleri: yeniler eskilere eklenir, eksik numaralar bulunur', () => {
  const merged = mergeEpisodes([episode(1), episode(2, 'Eski')], [episode(3), episode(2, 'Yeni')]);
  assert.deepEqual(merged.map(item => item.baslik), ['Bölüm 1', 'Yeni', 'Bölüm 3']);
  assert.deepEqual(missingNumbers([{ no: 1 }, { no: 4 }]), [2, 3]);
  assert.deepEqual(missingNumbers([]), []);
});

test('podcast kontrolü: yeni bölümleri kaydeder ve hemen yayınlar, Spotify\'a haftada bir gider', async t => {
  const context = setup(t);
  assert.deepEqual(await context.titles(), ['Bölüm 1', 'Bölüm 2']);
  context.latest = [episode(4), episode(3), episode(2)];
  assert.deepEqual(await context.service.refreshPodcast(), { total: 4, added: 2, missing: [] });
  assert.deepEqual(await context.titles(), ['Bölüm 1', 'Bölüm 2', 'Bölüm 3', 'Bölüm 4']);

  for (let day = 1; day <= 6; day += 1) {
    context.now = START + day * DAY_MS;
    assert.equal(await context.service.refreshPodcast(), null);
  }
  assert.equal(context.reads, 1);
  context.now = START + 7 * DAY_MS;
  context.latest = [episode(6)];
  assert.deepEqual(await context.service.refreshPodcast(), { total: 5, added: 1, missing: [5] });
  assert.equal(context.reads, 2);
});

test('podcast kontrolü: Spotify\'a ulaşılamazsa liste değişmez, ertesi gün yeniden denenir', async t => {
  const context = setup(t);
  context.latest = new Error('HTTP 504');
  await assert.rejects(context.service.refreshPodcast(), /HTTP 504/);
  assert.equal(context.stored, null);
  assert.deepEqual(await context.titles(), ['Bölüm 1', 'Bölüm 2']);
  context.now += DAY_MS;
  context.latest = [episode(3)];
  assert.equal((await context.service.refreshPodcast()).added, 1);
});

test('podcast: veritabanı yoksa yayınlanan dosya verilir; aynı bölümde yeni olan kaynak geçerlidir', async t => {
  const context = setup(t);
  context.latest = [episode(2, 'Spotify\'dan'), episode(3)];
  await context.service.refreshPodcast();
  context.databaseDown = true;
  assert.deepEqual(await context.titles(), ['Bölüm 1', 'Bölüm 2']);
  context.databaseDown = false;
  assert.deepEqual(await context.titles(), ['Bölüm 1', 'Spotify\'dan', 'Bölüm 3']);
  context.writeFile([episode(1), episode(2, 'Düzeltilmiş')], '2026-12-28');
  context.now += 11 * 60 * 1000;
  assert.deepEqual(await context.titles(), ['Bölüm 1', 'Düzeltilmiş', 'Bölüm 3']);
});

test('podcast kontrolü development ortamında zamanlanmaz; hata süreci düşürmez', async () => {
  const previous = process.env.NODE_ENV;
  const { error: logError } = console;
  const errors = [];
  console.error = (...args) => errors.push(args.join(' '));
  try {
    process.env.NODE_ENV = 'development';
    assert.equal(schedulePodcastRefresh(async () => null), null);
    process.env.NODE_ENV = 'production';
    const job = schedulePodcastRefresh(async () => { throw new Error('HTTP 504'); });
    await job.job();
    assert.match(errors[0], /yarın yeniden denenecek: HTTP 504/);
  } finally {
    stopSchedulers();
    console.error = logError;
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});
