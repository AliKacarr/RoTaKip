'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { TEFEKKUR_SECTIONS } = require('../../../src/server/modules/activity/activity.service');

const projectRoot = path.join(__dirname, '../../..');
const readClient = file => fs.readFileSync(path.join(projectRoot, 'src/client/features/tefekkur', file), 'utf8');
// vm bağlamındaki nesnelerin prototipi farklıdır; karşılaştırma düz nesnelerle yapılır.
const plain = value => JSON.parse(JSON.stringify(value));

const data = JSON.parse(fs.readFileSync(path.join(projectRoot, 'public/podcast.json'), 'utf8')).seriler.podcast;

// İstemci dosyaları klasik betik olduğundan Node'da sahte bir `window` ile yüklenir.
function loadClient(files, extra = {}) {
  const window = { escapeHtml: String, ...extra };
  const context = vm.createContext({ window, Date: { now: () => extra.clock?.now ?? 0 } });
  files.forEach(file => vm.runInContext(readClient(file), context));
  return window;
}

const { SECTIONS, seriProgress } = loadClient(['tefekkur-core.js', 'tefekkur-kuran-progress.js', 'tefekkur-seri-progress.js']).RoTaKipTefekkur;

test('podcast.json: bölümler birden başlayıp eksiksiz sıralanır, kimlikler tekildir', () => {
  assert.ok(data.items.length >= 47);
  assert.equal(data.kanalAdi, 'Ateizm Fikrine Cevaplar');
  data.items.forEach((item, index) => {
    assert.equal(item.no, index + 1);
    assert.match(item.videoId, /^[A-Za-z0-9]{22}$/);
    assert.ok(item.baslik && item.sureSaniye > 0, item.videoId);
    assert.doesNotMatch(item.baslik, /Bölüm|’|\s[?!]/);
  });
  assert.equal(new Set(data.items.map(item => item.videoId)).size, data.items.length);
});

test('podcast: seri sayfasında açılır, sunucuda izinlidir', () => {
  assert.deepEqual(plain(SECTIONS.podcast), { label: 'Ateizm Fikrine Cevaplar', kind: 'seri', tur: 'podcast' });
  assert.equal(seriProgress.isSeriesKey('podcast'), true);
  assert.equal(TEFEKKUR_SECTIONS.has('podcast'), true);
  assert.deepEqual(plain(seriProgress.routeOf('podcast')), { view: 'seri', bolum: 'podcast' });
  assert.equal(seriProgress.itemUrl(data.items[0], 'spotify'), `https://open.spotify.com/episode/${data.items[0].videoId}`);
  assert.equal(seriProgress.itemUrl({ videoId: 'abc' }, 'youtube'), 'https://www.youtube.com/watch?v=abc');
});

test('podcast araması: numara, "23. bölüm" ve başlıktaki sözcükler', () => {
  const found = query => plain(seriProgress.searchEpisodes(data.items, query)).map(index => data.items[index].no);
  assert.deepEqual(found('23'), [23]);
  assert.deepEqual(found('23. bölüm'), [23]);
  assert.deepEqual(found('big bang'), [18]);
  assert.ok(found('kuran').includes(13) && found('kur\'an').includes(13));
  assert.deepEqual(found('kuran 18'), [18]);
  assert.deepEqual(found('999'), []);
});

// --- Spotify oynatıcısı ---------------------------------------------------------------------------

const STATES = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };

// Sahte saat, sahte Spotify kartı: `ready()` ve `update()` kartın bildirimleri, `calls` karta giden komutlardır.
function setup(startSeconds = 0) {
  const clock = { now: 0, timers: new Map(), id: 0 };
  const tick = ms => {
    const end = clock.now + ms;
    for (;;) {
      const next = [...clock.timers].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      clock.timers.delete(next[0]);
      clock.now = next[1].at;
      next[1].run();
    }
    clock.now = end;
  };
  const window = loadClient([], {});
  window.RoTaKipTefekkur = { STAGE_STATES: STATES };
  window.setTimeout = (run, delay) => {
    clock.id += 1;
    clock.timers.set(clock.id, { at: clock.now + delay, run });
    return clock.id;
  };
  window.clearTimeout = id => clock.timers.delete(id);
  vm.runInContext(readClient('tefekkur-podcast-player.js'), vm.createContext({ window, Date: { now: () => clock.now } }));

  const calls = [];
  const listeners = {};
  const command = name => (...args) => calls.push([name, ...args]);
  const controller = { addListener: (name, run) => { listeners[name] = run; } };
  ['loadEntity', 'resume', 'restart', 'pause', 'seek', 'destroy'].forEach(name => { controller[name] = command(name); });
  const log = [];
  const player = window.RoTaKipTefekkur.spotifyEngine.create(
    { createController: (_host, _options, run) => run(controller) },
    { parentElement: { querySelector: () => 'iframe' } },
    { videoId: 'a', startSeconds, events: { onReady: () => log.push('ready'), onStateChange: ({ data: code }) => log.push(code), onError: event => log.push(event.data) } }
  );
  tick(0);
  const update = (seconds, extra = {}, id = 'a') => listeners.playback_update({ data: { isPaused: false, isBuffering: false, duration: 100000, position: seconds * 1000, playingURI: `spotify:episode:${id}`, ...extra } });
  return { player, calls, log, tick, update, ready: () => listeners.ready({}), take: () => calls.splice(0).map(call => call[0]) };
}

test('spotify oynatıcısı: kaldığı saniyede bekler, kart hazır olmadan verilen oynat isteği kaybolmaz', () => {
  const { player, calls, log, ready, update } = setup(42);
  assert.deepEqual(calls, [['loadEntity', 'spotify:episode:a', false, 42]]);
  assert.deepEqual(log, [STATES.CUED, 'ready']);
  assert.equal(player.getCurrentTime(), 42);
  calls.length = 0;
  player.playVideo();
  assert.deepEqual(calls, []);
  assert.equal(player.getPlayerState(), STATES.BUFFERING);
  ready();
  assert.deepEqual(calls, [['resume']]);
  // Bölüm açılırken gelen "duraklatıldı" bildirimi düğmeyi geri çevirmez.
  update(42, { isPaused: true, isBuffering: true });
  update(42, { isPaused: true });
  assert.equal(player.getPlayerState(), STATES.BUFFERING);
  update(42.8);
  assert.equal(player.getPlayerState(), STATES.PLAYING);
  assert.equal(player.getCurrentTime(), 42.8);
  assert.equal(player.getDuration(), 100);
  update(50, { isPaused: true });
  assert.equal(player.getPlayerState(), STATES.PAUSED);
});

test('spotify oynatıcısı: önceki bölümün bildirimi yok sayılır', () => {
  const { player, ready, update } = setup();
  player.loadVideoById({ videoId: 'b', startSeconds: 0 });
  ready();
  update(80, {}, 'a');
  assert.equal(player.getPlayerState(), STATES.BUFFERING);
  assert.equal(player.getCurrentTime(), 0);
  update(1, {}, 'b');
  assert.equal(player.getPlayerState(), STATES.PLAYING);
});

test('spotify oynatıcısı: bölüm açılırken duraklatılırsa ses gelir gelmez susturulur', () => {
  const { player, log, ready, update, take } = setup();
  ready();
  player.playVideo();
  player.pauseVideo();
  assert.equal(player.getPlayerState(), STATES.PAUSED);
  take();
  update(0.7);
  assert.deepEqual(take(), ['pause']);
  assert.equal(log.includes(STATES.PLAYING), false);
  player.playVideo();
  update(1);
  assert.equal(player.getPlayerState(), STATES.PLAYING);
});

test('spotify oynatıcısı: konum sona gelince biter; yeniden oynatınca eski konum ikinci kez bitirmez', () => {
  const { player, log, ready, update, take } = setup();
  ready();
  player.playVideo();
  update(98);
  update(100);
  update(100);
  assert.equal(log.filter(code => code === STATES.ENDED).length, 1);
  take();
  player.playVideo();
  assert.deepEqual(take(), ['restart']);
  assert.equal(player.getCurrentTime(), 0);
  update(100, { isBuffering: true });
  assert.equal(player.getPlayerState(), STATES.BUFFERING);
  update(0.5);
  assert.equal(player.getPlayerState(), STATES.PLAYING);
  assert.equal(log.filter(code => code === STATES.ENDED).length, 1);
});

test('spotify oynatıcısı: sarma sonrası gelen eski konum gösterilmez; başlamamış bölümde kart o saniyeden açılır', () => {
  const { player, calls, ready, update } = setup();
  calls.length = 0;
  player.seekTo(30);
  assert.deepEqual(calls, [['loadEntity', 'spotify:episode:a', false, 30]]);
  assert.equal(player.getPlayerState(), STATES.CUED);
  ready();
  player.playVideo();
  update(31);
  calls.length = 0;
  player.seekTo(70);
  assert.deepEqual(calls, [['seek', 70]]);
  update(32);
  assert.equal(player.getCurrentTime(), 70);
  update(70.6);
  assert.equal(player.getCurrentTime(), 70.6);
});

test('spotify oynatıcısı: hazır olmayan kart üç kez yeniden yüklenir, sonra hata verir; Oynat yeniden dener', () => {
  const { player, log, tick, ready, update, take } = setup();
  player.playVideo();
  take();
  for (let reload = 1; reload <= 3; reload += 1) {
    tick(8000);
    assert.deepEqual(take(), ['loadEntity']);
  }
  tick(8000);
  assert.deepEqual(take(), []);
  assert.equal(log.at(-1), 'timeout');
  assert.equal(player.getPlayerState(), STATES.PAUSED);
  player.playVideo();
  assert.deepEqual(take(), ['loadEntity']);
  ready();
  update(1);
  tick(60000);
  assert.equal(player.getPlayerState(), STATES.PLAYING);
  assert.equal(log.filter(code => code === 'timeout').length, 1);
});

test('spotify oynatıcısı: hazır kart çalmaya başlamazsa hata verir, kapatılınca zamanlayıcı kalmaz', () => {
  const first = setup();
  first.ready();
  first.player.playVideo();
  first.tick(20000);
  assert.equal(first.log.at(-1), 'timeout');
  const second = setup();
  second.player.playVideo();
  second.player.destroy();
  second.take();
  second.tick(60000);
  assert.deepEqual(second.take(), []);
  assert.equal(second.log.includes('timeout'), false);
});
