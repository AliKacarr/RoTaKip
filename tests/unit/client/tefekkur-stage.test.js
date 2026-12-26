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
async function setup() {
  const calls = [];
  const errors = [];
  let events = null;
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
        getPlayerState: () => 5
      };
    }
  };
  const window = { RoTaKipTefekkur: {}, RoTaKipMiniEdge: blankElement(), addEventListener() {}, setTimeout, clearTimeout, requestAnimationFrame: () => 1, cancelAnimationFrame() {} };
  vm.runInNewContext(source, { window, document: blankElement() });
  const stage = window.RoTaKipTefekkur.createStage({ id: 's', frameTitle: 'S', closeLabel: 'Kapat', engine });
  stage.configure({ onError: (code, requested) => errors.push([code, requested]) });
  const preparing = stage.ensure('a', { startSeconds: 7 });
  await new Promise(resolve => { setImmediate(resolve); });
  events.onReady();
  await preparing;
  return { stage, calls, errors, fail: data => events.onError({ data }), state: data => events.onStateChange({ data }) };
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
