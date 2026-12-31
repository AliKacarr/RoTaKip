'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../../../src/client/features/tefekkur/tefekkur-ilahi-player.js'), 'utf8');

// Her özelliği kendisi gibi davranan boş öğe: sahne kurulurken DOM'un ayrıntısı bu testte önemsizdir.
function blankElement() {
  const element = new Proxy(function blank() {}, {
    get: (_target, key) => (key === Symbol.toPrimitive ? () => '' : key === Symbol.iterator ? [][Symbol.iterator] : element),
    set: () => true,
    apply: () => element
  });
  return element;
}

// Sahte oynatıcı motoru: `calls` oynatıcıya giden komutlar, `errors` sayfaya bildirilen hatalardır.
async function setup({ edge = blankElement(), timers = { setTimeout, clearTimeout } } = {}) {
  const calls = [];
  const errors = [];
  let events = null;
  let playerState = 5;
  const command = name => options => calls.push([name, options?.videoId ?? null, options?.startSeconds ?? null]);
  const engine = {
    load: async () => ({}),
    create(_library, _host, options) {
      events = options.events;
      return {
        loadVideoById: command('load'),
        cueVideoById: command('cue'),
        playVideo: command('play'),
        pauseVideo: command('pause'),
        getIframe: blankElement,
        getCurrentTime: () => 0,
        getDuration: () => 0,
        getPlayerState: () => playerState
      };
    }
  };
  const window = { RoTaKipTefekkur: {}, RoTaKipMiniEdge: edge, addEventListener() {}, getComputedStyle: () => ({}), setInterval: () => 1, clearInterval() {}, ...timers, requestAnimationFrame: () => 1, cancelAnimationFrame() {} };
  vm.runInNewContext(source, { window, document: blankElement() });
  const stage = window.RoTaKipTefekkur.createStage({ id: 's', frameTitle: 'S', closeLabel: 'Kapat', engine });
  stage.configure({ onError: (code, requested) => errors.push([code, requested]) });
  const preparing = stage.ensure('a', { startSeconds: 7 });
  await new Promise(resolve => { setImmediate(resolve); });
  events.onReady();
  await preparing;
  return { stage, calls, errors, fail: data => events.onError({ data }), state: data => { playerState = data; events.onStateChange({ data }); } };
}

test('oynatıcı sahnesi: hata, videonun çalması istenip istenmediğiyle birlikte bildirilir', async () => {
  const { stage, errors, fail } = await setup();
  // Yalnız hazır bekletilen video: sıradaki kendiliğinden başlatılmamalıdır.
  fail(150);
  stage.load('b', { autoplay: false });
  fail(150);
  stage.load('c', { autoplay: true });
  fail(150);
  stage.load('d', { autoplay: true });
  stage.pause();
  fail(150);
  assert.deepEqual(errors, [[150, false], [150, false], [150, true], [150, false]]);
});

test('oynatıcı sahnesi: hata veren videoda Oynat videoyu yeniden yükler; podcast zaman aşımında yüklemez', async () => {
  const { stage, calls, errors, fail } = await setup();
  fail(150);
  stage.play();
  assert.deepEqual(calls, [['load', 'a', 7]]);
  fail(150);
  assert.deepEqual(errors.at(-1), [150, true]);
  stage.load('b', { autoplay: true });
  fail('timeout');
  calls.length = 0;
  stage.play();
  assert.deepEqual(calls, [['play', null, null]]);
});

// Kenara yaslanmayı ve elle ilerletilen zamanlayıcıyı izleyen kurulum.
async function setupTuck() {
  let timerId = 0;
  const pending = new Map();
  const hidden = [];
  let openTab = null;
  const edge = {
    bounds: () => ({ left: 0, right: 400 }),
    hiddenLeft: side => { hidden.push(side); return 456; },
    openLeft: () => 200,
    defaultPosition: () => ({ left: 200, top: 0 }),
    settle() {},
    createFlingTracker: () => ({ reset() {}, add() {}, side: () => null }),
    createTab: ({ onOpen }) => { openTab = onOpen; return { element: {}, show() {}, hide() {}, remove() {} }; }
  };
  const timers = {
    setTimeout: (callback, delay) => { timerId += 1; pending.set(timerId, { callback, delay }); return timerId; },
    clearTimeout: id => pending.delete(id)
  };
  const context = await setup({ edge, timers });
  const elapse = () => [...pending].filter(([, timer]) => timer.delay === 1000).forEach(([id, timer]) => {
    pending.delete(id);
    timer.callback();
  });
  return { ...context, hidden, elapse, openTab: () => openTab() };
}

test('oynatıcı sahnesi: kitaptan başlatılan kayıt ses başlayınca sağ kenara yaslanır, geri açılınca açık kalır', async () => {
  const { stage, state, hidden, elapse, openTab } = await setupTuck();
  stage.load('b');
  stage.dock({ tuck: true });
  elapse();
  assert.deepEqual(hidden, [], 'ses başlamadan görünür kalır');
  state(1);
  state(2);
  elapse();
  assert.deepEqual(hidden, [], 'duraklatılınca görünür kalır');
  state(1);
  elapse();
  assert.deepEqual(hidden, ['right']);
  openTab();
  hidden.length = 0;
  state(2);
  state(1);
  elapse();
  assert.deepEqual(hidden, [], 'kullanıcı geri açtıysa yeniden yaslanmaz');
});

test('oynatıcı sahnesi: başka sayfalardan köşeye geçen oynatıcı kendiliğinden yaslanmaz', async () => {
  const { stage, state, hidden, elapse } = await setupTuck();
  stage.dock();
  state(1);
  elapse();
  assert.deepEqual(hidden, []);
});
