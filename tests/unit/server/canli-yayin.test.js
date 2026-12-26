'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { createLiveStreamFinder } = require('../../../src/server/integrations/youtube/live-stream-finder');
const { BROADCASTS, createLiveBroadcastService } = require('../../../src/server/modules/inspiration/canli-yayin.service');

const live = (id, viewers, change = {}) => ({
  id, snippet: { liveBroadcastContent: 'live' }, status: { embeddable: true }, liveStreamingDetails: { concurrentViewers: String(viewers) }, ...change
});

// `videos`: kimliğe göre kayıtlar; `pages`: kanalın yükleme listesinin sayfaları.
function fakeYoutube({ videos = {}, pages = [] }) {
  const calls = [];
  return {
    calls,
    async fetchImpl(address) {
      const url = new URL(address);
      const resource = url.pathname.split('/').at(-1);
      const query = Object.fromEntries(url.searchParams);
      calls.push(resource === 'videos' ? query.id : `${query.playlistId}#${query.pageToken || 0}`);
      if (resource === 'videos') return { ok: true, json: async () => ({ items: query.id.split(',').map(id => videos[id]).filter(Boolean) }) };
      const page = Number(query.pageToken || 0);
      return {
        ok: true,
        json: async () => ({
          items: (pages[page] || []).map(videoId => ({ contentDetails: { videoId } })),
          ...(page + 1 < pages.length ? { nextPageToken: String(page + 1) } : {})
        })
      };
    }
  };
}

test('canlı yayın bulucu: bilinen yayın sürüyorsa tek istek yapılır', async () => {
  const { calls, fetchImpl } = fakeYoutube({ videos: { eski: live('eski', 5) } });
  assert.equal(await createLiveStreamFinder({ apiKey: 'k', fetchImpl }).findLiveStream('UCkanal', 'eski'), 'eski');
  assert.deepEqual(calls, ['eski']);
});

test('canlı yayın bulucu: yayın bitmişse yüklemelerden en çok izleneni bulur', async () => {
  const { calls, fetchImpl } = fakeYoutube({
    videos: {
      eski: live('eski', 9, { snippet: { liveBroadcastContent: 'none' } }),
      gomulemez: live('gomulemez', 99, { status: { embeddable: false } }),
      sirada: live('sirada', 0, { snippet: { liveBroadcastContent: 'upcoming' } }),
      az: live('az', 9),
      cok: live('cok', 10)
    },
    pages: [['sirada', 'gomulemez'], ['az', 'cok'], ['fazla']]
  });
  assert.equal(await createLiveStreamFinder({ apiKey: 'k', fetchImpl }).findLiveStream('UCkanal', 'eski'), 'cok');
  assert.deepEqual(calls, ['eski', 'UUkanal#0', 'sirada,gomulemez', 'UUkanal#1', 'az,cok']);
});

test('canlı yayın bulucu: yayın yoksa boş döner, anahtar yoksa ya da istek başarısızsa hata verir', async () => {
  const { calls, fetchImpl } = fakeYoutube({ pages: Array.from({ length: 9 }, () => ['x']) });
  assert.equal(await createLiveStreamFinder({ apiKey: 'k', fetchImpl }).findLiveStream('UCkanal', ''), '');
  assert.equal(calls.length, 8);
  await assert.rejects(createLiveStreamFinder({ apiKey: '', fetchImpl }).findLiveStream('UCkanal', 'a'), /YOUTUBE_API_KEY/);
  await assert.rejects(createLiveStreamFinder({ apiKey: 'k', fetchImpl: async () => ({ ok: false, status: 403 }) }).findLiveStream('UCkanal', 'a'), /403/);
});

test('canlı yayınlar: istekler paylaşılır, yenilenen kimlik hatırlanır, hatada bilinen yayın verilir', async t => {
  t.mock.method(console, 'warn', () => {});
  let time = 0;
  const asked = [];
  let answer = async (_channelId, known) => known;
  const { listTefekkurBroadcasts } = createLiveBroadcastService({
    now: () => time,
    findLiveStream: (channelId, known) => {
      asked.push(known);
      return answer(channelId, known);
    }
  });
  const [mekke, medine] = BROADCASTS;
  const [first, second] = await Promise.all([listTefekkurBroadcasts(), listTefekkurBroadcasts()]);
  assert.equal(first, second);
  assert.deepEqual(first, [{ key: 'mekke', videoId: mekke.videoId, canli: true }, { key: 'medine', videoId: medine.videoId, canli: true }]);
  assert.equal(asked.length, 2);

  time = 10 * 60 * 1000;
  answer = async channelId => (channelId === mekke.channelId ? 'yeni' : '');
  assert.deepEqual(await listTefekkurBroadcasts(), [{ key: 'mekke', videoId: 'yeni', canli: true }, { key: 'medine', videoId: medine.videoId, canli: false }]);

  time *= 2;
  answer = async () => { throw new Error('kota'); };
  assert.deepEqual(await listTefekkurBroadcasts(), [{ key: 'mekke', videoId: 'yeni', canli: true }, { key: 'medine', videoId: medine.videoId, canli: true }]);
  // Hatanın ardından on dakika beklenmez.
  time += 2 * 60 * 1000;
  await listTefekkurBroadcasts();
  assert.equal(asked.length, 8);
});

test('canlı yayınlar istemcideki yayınlarla aynıdır', () => {
  const window = {};
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../../src/client/features/tefekkur/tefekkur-core.js'), 'utf8'), vm.createContext({ window }));
  assert.deepEqual(Object.keys(window.RoTaKipTefekkur.SECTIONS['mekke-medine'].yayinlar), BROADCASTS.map(({ key }) => key));
});
