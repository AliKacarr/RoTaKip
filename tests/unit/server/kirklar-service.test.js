'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createEpisodeFinder, parseEpisodeTitle } = require('../../../src/server/integrations/youtube/episode-finder');
const { createKirklarService } = require('../../../src/server/modules/inspiration/kirklar.service');

const HOUR_MS = 60 * 60 * 1000;
const settle = () => new Promise(resolve => setImmediate(resolve));

test('bölüm bulucu: başlıktan numara ve ad okunur, başka programlar alınmaz', () => {
  assert.deepEqual(parseEpisodeTitle('Mâlâyâni Ne Demektir? | 40 Hadis | #B5', '40 Hadis'), { no: 5, baslik: 'Mâlâyâni Ne Demektir?' });
  assert.deepEqual(parseEpisodeTitle('Efendimiz’in (s.a.v) Ahlakı | Edep | 40 Hadis #B19', '40 Hadis'), { no: 19, baslik: 'Efendimiz\'in (a.s.m.) Ahlakı | Edep' });
  ['Takva | Vahiy Sözlüğü #B14', 'Veda | 40 Hadise | #B40', 'Tanıtım | 40 Hadis', '40 Hadis | #B3', '', undefined].forEach(title => {
    assert.equal(parseEpisodeTitle(title, '40 Hadis'), null, title);
  });
});

test('bölüm bulucu: bilinen bölüme kadar okur, oynatılamayanı atlar, numara sırasıyla verir', async () => {
  const upload = (videoId, title) => ({ contentDetails: { videoId }, snippet: { title } });
  const pages = [
    { nextPageToken: 'iki', items: [upload('y', 'Yeni | 40 Hadis | #B21'), upload('g', 'Gizli | 40 Hadis | #B20'), upload('d', 'Başka video')] },
    { nextPageToken: 'uc', items: [upload('o', 'Önceki | 40 Hadis | #B19'), upload('b', 'Bilinen | 40 Hadis | #B18')] }
  ];
  const requests = [];
  const fetchImpl = async url => {
    const { pathname, searchParams } = new URL(url);
    requests.push(pathname.split('/').at(-1));
    if (pathname.endsWith('/playlistItems')) {
      assert.equal(searchParams.get('playlistId'), 'UUkanal');
      return { ok: true, json: async () => pages.shift() };
    }
    const video = (id, embeddable = true) => ({ id, status: { embeddable, privacyStatus: 'public' }, contentDetails: { duration: 'PT20M' } });
    return { ok: true, json: async () => ({ items: [video('y'), video('g', false), video('o')] }) };
  };
  const { findNewEpisodes } = createEpisodeFinder({ apiKey: 'k', fetchImpl });
  assert.deepEqual(await findNewEpisodes({ channelId: 'UCkanal', series: '40 Hadis', after: 18 }), [
    { no: 19, videoId: 'o', baslik: 'Önceki', konu: '', sureSaniye: 1200 },
    { no: 21, videoId: 'y', baslik: 'Yeni', konu: '', sureSaniye: 1200 }
  ]);
  assert.deepEqual(requests, ['playlistItems', 'playlistItems', 'videos']);
});

test('40lar: yeni bölümler yanıtı bekletmeden eklenir, altı saatte bir sorulur, hatada bilinenler kalır', async t => {
  const publicPath = fs.mkdtempSync(path.join(os.tmpdir(), 'rotakip-kirklar-'));
  t.after(() => fs.rmSync(publicPath, { recursive: true, force: true }));
  const series = (baslik, numbers) => ({ baslik, items: numbers.map(no => ({ no })) });
  fs.writeFileSync(path.join(publicPath, '40lar.json'), JSON.stringify({ seriler: { '40-hadis': series('40 Hadis', [1, 2]), '40-oncu': series('40 Öncü', [1]) } }));
  const context = { now: 0, calls: [], answer: [{ no: 3 }] };
  const { getKirklar } = createKirklarService({
    publicPath,
    now: () => context.now,
    findNewEpisodes: async options => {
      context.calls.push(options.after);
      if (context.answer instanceof Error) throw context.answer;
      return context.answer;
    }
  });
  const numbers = async () => (await getKirklar())['40-hadis'].items.map(item => item.no);
  t.mock.method(console, 'warn', () => {});

  assert.deepEqual(await numbers(), [1, 2]);
  await settle();
  assert.deepEqual(await numbers(), [1, 2, 3]);
  assert.deepEqual((await getKirklar())['40-oncu'].items, [{ no: 1 }]);
  assert.deepEqual(context.calls, [2]);

  context.now = 7 * HOUR_MS;
  context.answer = new Error('HTTP 403');
  await numbers();
  await settle();
  assert.deepEqual(await numbers(), [1, 2, 3]);
  assert.equal(context.calls.length, 2);
  // Başarısız soru yarım saat sonra yinelenir.
  context.now += HOUR_MS;
  context.answer = [{ no: 3 }, { no: 4 }];
  await numbers();
  await settle();
  assert.deepEqual(await numbers(), [1, 2, 3, 4]);
});
