'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { ACCOUNT_DATA_LIMITS } = require('../../../src/server/modules/accounts/account.models');

const read = name => fs.readFileSync(path.join(__dirname, '../../../src/client', name), 'utf8');
const DATA_SOURCE = read('features/sayfam/sayfam-chain-data.js');
const SHAPES_SOURCE = read('features/sayfam/sayfam-chain-shapes.js');
const plain = value => JSON.parse(JSON.stringify(value));

// Klasik betikler sahte saat ve depolamayla yüklenir. Saat İstanbul'a göredir.
function load(now = '2027-01-02T12:00:00+03:00', stored = null) {
  const items = new Map(stored ? [['rotakip:zincir', JSON.stringify(stored)]] : []);
  const window = {
    localStorage: { getItem: key => items.get(key) ?? null, setItem: (key, value) => items.set(key, value) },
    addEventListener() {},
    dispatchEvent() {}
  };
  class FakeDate extends Date {
    static now() { return Date.parse(now); }
  }
  const context = vm.createContext({ window, Date: FakeDate, Intl, CustomEvent: class {} });
  vm.runInContext(DATA_SOURCE, context);
  vm.runInContext(SHAPES_SOURCE, context);
  return { data: window.RoTaKipChainData, shapes: window.RoTaKipChainShapes, items };
}

function stateWith(data, shape, dates) {
  const habit = data.createHabit({ name: 'Kitap', shape });
  const state = { habits: [habit], days: {} };
  dates.forEach(date => data.setMarked(state, habit.id, date, true));
  return { state, habit };
}

test('her gün kuralı: boş gün seriyi bitirir, bugün işaretlenmediyse seri bozulmaz', () => {
  const { data } = load();
  const { state, habit } = stateWith(data, 'sarmal', ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-31', '2027-01-01']);
  let stats = data.statsOf(state, habit);
  assert.deepEqual([stats.streak, stats.longest, stats.unit, stats.doneToday], [2, 4, 'gün', false]);
  data.setMarked(state, habit.id, '2027-01-02', true);
  stats = data.statsOf(state, habit);
  assert.deepEqual([stats.streak, stats.monthCount, stats.yearCount, stats.doneToday], [3, 2, 2, true]);
  data.setMarked(state, habit.id, '2027-01-01', false);
  assert.equal(data.statsOf(state, habit).streak, 1);
});

test('haftalık kural: dört günlü haftalar sayılır, süren hafta seriyi bozmaz', () => {
  const { data } = load();
  // 14 Aralık haftası 4, 21 Aralık haftası 5, 28 Aralık haftası (bu hafta) şimdilik 1 gün.
  const { state, habit } = stateWith(data, 'sonsuzluk', [
    '2026-12-14', '2026-12-15', '2026-12-17', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-28'
  ]);
  let stats = data.statsOf(state, habit);
  assert.deepEqual([stats.streak, stats.longest, stats.weekCount, stats.unit], [2, 2, 1, 'hafta']);
  ['2026-12-29', '2026-12-31', '2027-01-02'].forEach(date => data.setMarked(state, habit.id, date, true));
  stats = data.statsOf(state, habit);
  assert.deepEqual([stats.streak, stats.weekCount], [3, 4]);
  // Resim değişince günler aynı kalır, kural değişir: 2 Ocak'tan önceki gün boş.
  assert.deepEqual([data.statsOf(state, { ...habit, shape: 'tablo' }).streak, data.statsOf(state, { ...habit, shape: 'tablo' }).unit], [1, 'gün']);
});

test('gün İstanbul saatine göre değişir; gelecek gün işaretlenmez; yıl başı haftası önceki yılın resmindedir', () => {
  const { data } = load('2027-01-01T22:30:00Z');
  assert.equal(data.today(), '2027-01-02');
  const { state, habit } = stateWith(data, 'sonsuzluk', ['2027-01-03']);
  assert.deepEqual(plain(data.dateKeys(state, habit.id)), []);
  assert.equal(data.weekStart('2027-01-02'), '2026-12-28');
  assert.equal(data.pictureYear('sonsuzluk', '2027-01-02'), 2026);
  assert.equal(data.pictureYear('sonsuzluk', '2027-01-04'), 2027);
  assert.equal(data.pictureYear('sarmal', '2027-01-02'), 2027);
});

test('bozuk kayıt temizlenir, silinen alışkanlığın günleri düşer', () => {
  const { data, items } = load(undefined, {
    habits: [{ id: 'habc12', name: '  Kitap   okuma ', shape: 'yok', color: 'red' }, { id: '__proto__', name: 'x' }, { id: 'hbos12', name: ' ' }],
    days: { habc12: { '2027-01': [2, 1, 2, 40, 'x'], '2027-13': [1], '2026-02': [29] }, hsilin: { '2027-01': [1] } }
  });
  const state = data.load();
  assert.deepEqual(plain(state.habits.map(({ name, shape, color }) => [name, shape, color])), [['Kitap okuma', 'tablo', data.COLORS[0]]]);
  assert.deepEqual(plain(state.days), { habc12: { '2027-01': [1, 2] } });
  assert.equal(data.update(current => { current.habits = []; }), true);
  assert.deepEqual(JSON.parse(items.get('rotakip:zincir')), { habits: [], days: {} });
});

test('her resimde yılın her günü (haftalık resimde her haftası) tam bir kez yer alır', () => {
  const { data, shapes } = load();
  // 2026 düz, 2028 artık, 2029 pazartesi başlayan (53 haftalı) yıl.
  [2026, 2028, 2029].forEach(year => {
    const days = [];
    for (let date = `${year}-01-01`; date.startsWith(String(year)); date = data.addDays(date, 1)) days.push(date);
    const mondays = days.filter(date => data.weekday(date) === 0);
    data.SHAPES.forEach(({ key, rule }) => [false, true].forEach(portrait => {
      const { cells, box } = shapes.build(key, year, { portrait });
      assert.deepEqual(plain(cells.map(cell => cell.week || cell.date)).sort(), rule === 'week' ? mondays : days, `${key} ${year}`);
      assert.ok(box.every(Number.isFinite), key);
      cells.forEach(({ x, y }) => assert.ok(x >= box[0] && x <= box[0] + box[2] && y >= box[1] && y <= box[1] + box[3], `${key} taşıyor`));
      assert.doesNotMatch(shapes.svg(key, year, { counts: new Map(), name: 'Ad', portrait }), /NaN|undefined/, key);
    }));
  });
  assert.equal(shapes.build('sonsuzluk', 2029).cells.length, 53);
  assert.equal(shapes.build('sonsuzluk', 2027).cells[0].week, '2027-01-04');
});

test('halka dördüncü günde boyanır, fazla günler ışın olur; alışkanlık adı kaçırılır', () => {
  const { shapes } = load();
  const draw = count => shapes.svg('sonsuzluk', 2027, { counts: new Map([['2027-01-04', count]]), name: '<b>Ad</b>' });
  assert.deepEqual([3, 4, 6].map(count => (draw(count).match(/sc-week-part is-on/g) || []).length), [3, 4, 4]);
  assert.deepEqual([3, 4, 6].map(count => (draw(count).match(/sc-week-ray is-on/g) || []).length), [0, 0, 2]);
  assert.deepEqual([3, 4].map(count => /is-week is-done/.test(draw(count))), [false, true]);
  assert.doesNotMatch(draw(0), /<b>/);
});

test('resmin içindeki ad kısaysa yıl kadar büyük yazılır, uzunsa sığacak kadar küçülür', () => {
  const { shapes } = load();
  const nameOf = name => [...shapes.svg('sonsuzluk', 2027, { counts: new Map(), name }).matchAll(/is-name" font-size="([\d.]+)"[^>]*>([^<]*)</g)].map(match => [Number(match[1]), match[2]]);
  assert.deepEqual(nameOf('deneme'), [[24, 'deneme']]);
  const long = nameOf('Her sabah yarım saat Risale okumak lazım');
  assert.ok(long.length <= 4 && long[0][0] >= 13 && long[0][0] < 24);
  assert.equal(long.map(line => line[1]).join(' '), 'Her sabah yarım saat Risale okumak lazım');
  assert.match(nameOf('a'.repeat(40))[0][1], /^a{14}…$/);
});

test('10 alışkanlığın beş yıllık kaydı hesap sınırına sığar', () => {
  const { data } = load('2031-12-31T12:00:00+03:00');
  const full = { habits: [], days: {} };
  for (let index = 0; index < data.MAX_HABITS; index++) {
    const habit = data.createHabit({ name: 'ğ'.repeat(data.NAME_MAX), shape: 'zaman-haritasi' });
    full.habits.push({ ...habit, id: `${habit.id}${index}` });
    const months = full.days[`${habit.id}${index}`] = {};
    for (let month = 0; month < 60; month++) {
      const key = `${2027 + Math.floor(month / 12)}-${String(month % 12 + 1).padStart(2, '0')}`;
      months[key] = Array.from({ length: data.monthLength(key) }, (_item, day) => day + 1);
    }
  }
  assert.ok(Buffer.byteLength(JSON.stringify(full)) < ACCOUNT_DATA_LIMITS.zincir * 0.75);
});

test('kayıt hesaba eşitlenir; ilk girişte iki cihazın günleri toplanır', () => {
  const source = read('shared/account-sync.js');
  assert.match(source, /'rotakip:zincir': \{ remote: 'zincir'/);
  const window = {
    RoTaKipAccount: { ready: new Promise(() => {}), current: () => ({}) }, localStorage: { getItem: () => null, setItem() {} }, addEventListener() {}
  };
  vm.runInNewContext(source, { window, document: { addEventListener() {} }, Storage: class {}, console });
  const habit = { id: 'habc12', name: 'Kitap', createdOn: '2027-01-01' };
  const merged = plain(window.RoTaKipAccountSync.mergeValues(
    { habits: [habit], days: { habc12: { '2027-01': [1, 2] } } },
    { habits: [habit, { ...habit, id: 'hdef34' }], days: { habc12: { '2027-01': [2, 3], '2026-12': [31] }, hdef34: { '2027-01': [2] } } }
  ));
  const { data } = load();
  const state = data.normalize(merged);
  assert.equal(state.habits.length, 2);
  assert.deepEqual(plain(state.days), { habc12: { '2026-12': [31], '2027-01': [1, 2, 3] }, hdef34: { '2027-01': [2] } });
});
