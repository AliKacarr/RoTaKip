'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SOURCE = fs.readFileSync(path.join(__dirname, '../../../src/client/shared/prayer-log.js'), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const ROW = { tarih: '2026-12-28', imsak: '06:44', gunes: '08:15', ogle: '13:06', ikindi: '15:28', aksam: '17:47', yatsi: '19:12' };
const at = time => Date.parse(`2026-12-28T${time}:00+03:00`);

// Klasik betik, sahte saat ve depolamayla yüklenir; `tick` bekleyen süreleri doldurur.
function load({ now = at('13:30'), stored = null } = {}) {
  const items = new Map(stored ? [['rotakip:namaz', JSON.stringify(stored)]] : []);
  const env = { now, timers: [], added: [], marks: [], fetches: [] };
  class FakeDate extends Date {
    static now() { return env.now; }
  }
  const element = () => ({
    dataset: {}, parts: {}, style: { setProperty() {} }, attributes: {}, hidden: false, textContent: '', remove() {},
    classList: { toggle() {} },
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(_type, listener) { this.click = listener; },
    querySelector(selector) { return this.parts[selector] ||= element(); }
  });
  const window = {
    localStorage: { getItem: key => items.get(key) ?? null, setItem: (key, value) => items.set(key, value) },
    addEventListener(type, listener) { if (type !== 'storage') env.changed = listener; },
    dispatchEvent() { env.changed(); },
    setTimeout(callback, delay) {
      const timer = { callback, at: env.now + delay };
      env.timers.push(timer);
      return timer;
    },
    clearTimeout(timer) { env.timers = env.timers.filter(item => item !== timer); }
  };
  const document = { querySelector: () => null, querySelectorAll: () => env.marks, createElement: element, body: { appendChild: node => env.added.push(node) } };
  const fetch = async url => {
    env.fetches.push(url);
    return { ok: true, json: async () => ({ times: [ROW] }) };
  };
  class CustomEvent {}
  vm.runInNewContext(SOURCE, { window, document, fetch, Date: FakeDate, Intl, CustomEvent, console });
  env.log = window.RoTaKipPrayerLog;
  env.advance = async ms => {
    env.now += ms;
    const due = env.timers.filter(timer => timer.at <= env.now);
    env.timers = env.timers.filter(timer => timer.at > env.now);
    due.forEach(timer => timer.callback());
    await new Promise(resolve => { setImmediate(resolve); });
  };
  return env;
}

test('namaz günü imsakta değişir; vakti giren namazlar sayılır', () => {
  const { log } = load();
  const locate = time => {
    const { dateKey, entered, current } = log.locate(ROW, log.istanbulNow(at(time)));
    return [dateKey, entered, current];
  };
  assert.deepEqual(locate('00:30'), ['2026-12-27', 5, 'yatsi']);
  assert.deepEqual(locate('06:44'), ['2026-12-28', 1, 'sabah']);
  assert.deepEqual(locate('09:00'), ['2026-12-28', 1, null]);
  assert.deepEqual(locate('13:30'), ['2026-12-28', 2, 'ogle']);
  assert.deepEqual(locate('23:50'), ['2026-12-28', 5, 'yatsi']);
  // Vakitler bilinmiyorsa işaretleme engellenmez.
  assert.deepEqual(plain(log.locate(null, log.istanbulNow(at('09:00')))), { dateKey: '2026-12-28', entered: 5, current: null, known: false });
  assert.equal(log.addDays('2027-01-01', -1), '2026-12-31');
});

test('bozuk kayıt ayıklanır, yalnız son 7 gün kalır', () => {
  const env = load();
  const { log } = env;
  const state = log.normalize({ auto: 'evet', days: { dün: { ogle: 'k' }, '2026-12-28': { ogle: 'k', sabah: 'x', yatsi: 'z:abc1', kusluk: 'k' }, '2026-12-27': {} } });
  assert.deepEqual(plain(state), { auto: false, button: true, days: { '2026-12-28': { ogle: 'k' } } });
  assert.equal(log.countDay(state, '2026-12-28'), 1);
  const many = Object.fromEntries(Array.from({ length: 30 }, (_item, index) => [log.addDays('2026-12-30', -index), { ogle: 'k' }]));
  const kept = Object.keys(log.normalize({ days: many }).days).sort();
  assert.deepEqual([kept[0], kept.at(-1)], ['2026-12-21', '2026-12-28'], 'eski ve ileri tarihli günler silinir');
  // İmsaktan önce panelin ilk günü bir gün geridedir; o da silinmemiş olmalı.
  env.now = at('00:30');
  const first = log.addDays(log.locate(ROW, log.istanbulNow(env.now)).dateKey, 1 - log.KEEP_DAYS);
  assert.ok(log.normalize({ days: many }).days[first]);
});

test('tesbihat bitince yalnız seçenek açıkken ve vaktin kendisi işaretlenir', async () => {
  const run = async (stored, vakit, now) => {
    const env = load({ stored, now });
    const tracker = env.log.createTesbihatTracker(() => true);
    tracker.update(vakit);
    await env.advance(30000);
    assert.deepEqual(plain(env.log.load().days), {}, 'hemen sona kaydırmak okumak sayılmaz');
    await env.advance(30000);
    return env;
  };
  const env = await run({ auto: true, days: {} }, 'ogle');
  assert.equal(env.log.markOf(env.log.load(), '2026-12-28', 'ogle'), 't');

  const off = await run({ auto: false, days: {} }, 'ogle');
  assert.equal(off.fetches.length, 0);
  assert.deepEqual(plain(off.log.load().days), {});
  assert.deepEqual(plain((await run({ auto: true, days: {} }, 'ikindi')).log.load().days), {});
  const night = await run({ auto: true, days: {} }, 'yatsi', at('00:30'));
  assert.deepEqual(plain(night.log.load().days), { '2026-12-27': { yatsi: 't' } });
});

test('konfeti yalnız günün beş vakti tamamlanınca çıkar; tesbihatla tamamlanınca da', async () => {
  const day = { sabah: 'k', ikindi: 'k', aksam: 'k', yatsi: 'k' };
  const env = load({ stored: { auto: true, days: { '2026-12-28': day } } });
  const confetti = () => env.added.filter(node => node.className === 'prayer-log-confetti').length;
  assert.equal(env.log.celebrateIfComplete('2026-12-28'), false);
  assert.equal(confetti(), 0);
  env.log.createTesbihatTracker(() => true).update('ogle');
  await env.advance(60000);
  assert.equal(env.log.countDay(env.log.load(), '2026-12-28'), 5);
  assert.equal(confetti(), 1);
});

test('tesbihatın sonundaki düğme işaretler ve geri alır; vakti girmemiş namazda gizlidir', async () => {
  const env = load({ stored: { auto: false, days: { '2026-12-28': { ogle: 't' } } } });
  const [ogle, ikindi] = env.marks = ['ogle', 'ikindi'].map(key => env.log.createMarkButton(key));
  assert.equal(ogle.hidden, true, 'vakitler okunana kadar gizlidir');
  await env.advance(0);
  assert.equal(ogle.hidden, false);
  assert.equal(ikindi.hidden, true);
  const button = ogle.querySelector('button');
  assert.equal(ogle.querySelector('b').textContent, 'Öğle namazı kılındı');
  assert.equal(button.attributes['aria-pressed'], 'true');
  const press = async () => {
    button.click();
    await env.advance(0);
    return [env.log.markOf(env.log.load(), '2026-12-28', 'ogle'), button.attributes['aria-pressed'], ogle.querySelector('small').textContent];
  };
  assert.deepEqual(await press(), [null, 'false', '']);
  assert.equal(ogle.querySelector('b').textContent, 'Öğle namazını kıldım');
  assert.deepEqual(await press(), ['k', 'true', '']);
  // İkindi vakti girince düğmesi kendiliğinden belirir.
  await env.advance(2 * 3600000);
  assert.equal(ikindi.hidden, false);
  assert.equal(env.fetches.length, 1);
  // Panelden kapatılınca işaretli vakitte de gizlenir, açılınca geri gelir.
  const show = async value => {
    env.log.update(state => { state.button = value; });
    await env.advance(0);
    return [ogle.hidden, ikindi.hidden];
  };
  assert.deepEqual(await show(false), [true, true]);
  assert.deepEqual(await show(true), [false, false]);
});

test('sona bir dakika dolmadan gelinince düğme geri sayar, süre dolunca işaretler', async () => {
  const start = async (stored, vakit = 'ogle') => {
    const env = load({ stored });
    env.marks = [env.log.createMarkButton(vakit)];
    env.tracker = env.log.createTesbihatTracker(() => true);
    env.tracker.update(vakit);
    await env.advance(0);
    env.left = () => env.marks[0].querySelector('i').dataset.left;
    env.mark = () => env.log.markOf(env.log.load(), '2026-12-28', vakit);
    return env;
  };
  const env = await start({ auto: true, days: {} });
  assert.equal(env.left(), 60);
  await env.advance(1000);
  assert.equal(env.left(), 59);
  await env.advance(59000);
  assert.equal(env.mark(), 't');
  assert.equal(env.left(), '');

  // Kendiliğinden işaretlenmeyecekse geri sayım da yoktur.
  assert.equal((await start({ auto: false, days: {} })).left(), '');
  assert.equal((await start({ auto: true, days: {} }, 'sabah')).left(), '');

  // Geri sayarken okuyucudan çıkılır ya da düğmeye dokunulursa sayım biter; geri alınan işaret yeniden konmaz.
  const left = await start({ auto: true, days: {} });
  left.tracker.stop();
  await left.advance(0);
  assert.equal(left.left(), '');
  const touched = await start({ auto: true, days: {} });
  const button = touched.marks[0].querySelector('button');
  button.click();
  await touched.advance(0);
  assert.deepEqual([touched.mark(), touched.left()], ['k', '']);
  button.click();
  await touched.advance(60000);
  assert.deepEqual([touched.mark(), touched.left()], [null, '']);
});
