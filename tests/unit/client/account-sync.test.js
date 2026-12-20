'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SOURCE = fs.readFileSync(path.join(__dirname, '../../../src/client/shared/account-sync.js'), 'utf8');

// Tarayıcının kullanılan kısmı: Storage, localStorage, StorageEvent, fetch, zamanlayıcılar.
function createEnvironment({ remoteItems = {}, local = {}, meta = null, account }) {
  class Storage {
    constructor() { this.map = new Map(); }
    getItem(key) { return this.map.has(key) ? this.map.get(key) : null; }
    setItem(key, value) { this.map.set(key, String(value)); }
    removeItem(key) { this.map.delete(key); }
  }
  const storage = new Storage();
  Object.entries(local).forEach(([key, value]) => storage.map.set(key, JSON.stringify(value)));
  if (meta) storage.map.set('rotakip:account-sync', JSON.stringify(meta));

  const listeners = {};
  const storageEvents = [];
  const puts = [];
  const remote = JSON.parse(JSON.stringify(remoteItems));
  let clock = 1;
  let current = { status: 'signed-in', account, groups: [] };

  const window = {
    localStorage: storage,
    location: { href: 'http://localhost/tesbihat' },
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout: () => {},
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
    dispatchEvent: event => { if (event.type === 'storage') storageEvents.push(event.key); },
    RoTaKipAccount: {
      ready: Promise.resolve(current),
      current: () => current
    }
  };
  const context = {
    window,
    document: { visibilityState: 'visible', addEventListener: () => {} },
    Storage,
    CustomEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init); } },
    StorageEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init); } },
    console,
    fetch: async (url, options = {}) => {
      if (url === '/api/me/data') {
        return { ok: true, json: async () => ({ items: remote }) };
      }
      const key = decodeURIComponent(url.split('/').pop());
      const body = JSON.parse(options.body);
      clock += 1;
      remote[key] = { data: body.data, updatedAt: `t${clock}` };
      puts.push([key, body.data]);
      return { ok: true, status: 200, json: async () => ({ success: true, updatedAt: `t${clock}` }) };
    }
  };
  vm.createContext(context);
  vm.runInContext(SOURCE, context);
  return {
    storage,
    puts,
    remote,
    storageEvents,
    api: window.RoTaKipAccountSync,
    setAccount(next) {
      current = next;
      (listeners['rotakip:account-changed'] || []).forEach(fn => fn());
    },
    read: key => JSON.parse(storage.getItem(key))
  };
}

const flush = () => new Promise(resolve => setImmediate(resolve));
const settle = async () => { for (let i = 0; i < 10; i += 1) await flush(); };

test('birleştirme: diziler kimliğe göre (önce hesaptakiler), nesneler alan alan; tek değerde hesap kazanır', () => {
  const env = createEnvironment({ account: null });
  const merged = env.api.mergeValues(
    { v: 2, subscribed: ['a', 'b'], liked: [{ id: 'x', t: 1 }], autoplay: false },
    { v: 2, subscribed: ['b', 'c'], liked: [{ id: 'x', t: 9 }, { id: 'y' }], autoplay: true, historyPaused: true }
  );
  assert.deepEqual(JSON.parse(JSON.stringify(merged)), {
    v: 2, subscribed: ['a', 'b', 'c'], liked: [{ id: 'x', t: 1 }, { id: 'y' }], autoplay: false, historyPaused: true
  });
});

test('birleştirme: zamanlı kayıtlarda yenisi kazanır, liste en yeni başta sıralanır (misafir → hesap)', () => {
  const env = createEnvironment({ account: null });
  const merged = env.api.mergeValues(
    {
      v: 2,
      subscribed: ['a'],
      history: [{ id: 'eski', at: 100 }, { id: 'ortak', at: 200, position: 10 }],
      kuran: { items: { s1: { t: 30, done: false, at: 500 } } }
    },
    {
      v: 2,
      subscribed: ['misafir'],
      history: [{ id: 'ortak', at: 900, position: 80 }, { id: 'yeni', at: 800 }],
      kuran: { items: { s1: { t: 5, done: false, at: 100 }, s2: { t: 1, done: false, at: 50 } } }
    }
  );
  const plain = JSON.parse(JSON.stringify(merged));
  assert.deepEqual(plain.subscribed, ['a', 'misafir']);
  assert.deepEqual(plain.history.map(item => [item.id, item.at]), [['ortak', 900], ['yeni', 800], ['eski', 100]]);
  assert.equal(plain.history[0].position, 80);
  assert.deepEqual(plain.kuran.items, { s1: { t: 30, done: false, at: 500 }, s2: { t: 1, done: false, at: 50 } });
});

test('ilk girişte cihazdaki kayıt hesaptakiyle birleşir ve hesaba gönderilir', async () => {
  const env = createEnvironment({
    account: { _id: 'u1' },
    local: { 'rotakip:articles:saved': [{ id: 'yerel' }] },
    remoteItems: { 'articles-saved': { data: [{ id: 'hesap' }], updatedAt: 't1' } }
  });
  await settle();
  assert.deepEqual(env.read('rotakip:articles:saved').map(item => item.id), ['hesap', 'yerel']);
  assert.deepEqual(env.puts.map(([key]) => key), ['articles-saved']);
  assert.deepEqual(env.remote['articles-saved'].data.map(item => item.id), ['hesap', 'yerel']);
});

test('ilk girişte bugünkü misafir okuma süresi hesaptaki süreyle toplanır', async () => {
  const key = 'rotakip:books:time';
  const env = createEnvironment({
    account: { _id: 'u1' },
    local: { [key]: { day: 1, ms: 120000, at: 8 } },
    remoteItems: { 'books-time': { data: { day: 1, ms: 600000, at: 4 }, updatedAt: 't1' } }
  });
  await settle();
  assert.equal(env.read(key).ms, 720000);
  assert.equal(env.remote['books-time'].data.ms, 720000);
});

test('bağlı cihazda hesaptaki yeni kayıt yerelin yerine yazılır ve sekmelere storage olayıyla bildirilir', async () => {
  const env = createEnvironment({
    account: { _id: 'u1' },
    meta: { accountId: 'u1', keys: { 'rotakip:tefekkur-favorites': { syncedAt: 't1', dirty: false } } },
    local: { 'rotakip:tefekkur-favorites': { v: 1, items: [{ key: 'eski' }] } },
    remoteItems: { 'tefekkur-favorites': { data: { v: 1, items: [{ key: 'yeni' }] }, updatedAt: 't5' } }
  });
  await settle();
  assert.deepEqual(env.read('rotakip:tefekkur-favorites').items.map(item => item.key), ['yeni']);
  assert.ok(env.storageEvents.includes('rotakip:tefekkur-favorites'));
  assert.equal(env.puts.length, 0);
});

test('gönderilmemiş yerel değişiklik hesaptakinin üstüne yazılır; yerel yazma izlenip gönderilir', async () => {
  const env = createEnvironment({
    account: { _id: 'u1' },
    meta: { accountId: 'u1', keys: { 'rotakip:tefekkur-kuran': { syncedAt: 't1', dirty: true } } },
    local: { 'rotakip:tefekkur-kuran': { list: 'sure', pos: 7 } },
    remoteItems: { 'tefekkur-kuran': { data: { list: 'sure', pos: 3 }, updatedAt: 't2' } }
  });
  await settle();
  assert.equal(env.read('rotakip:tefekkur-kuran').pos, 7);
  assert.deepEqual(env.remote['tefekkur-kuran'].data, { list: 'sure', pos: 7 });

  env.storage.setItem('rotakip:videos:v1', JSON.stringify({ v: 2, subscribed: ['k'] }));
  env.storage.setItem('rotakip:tesbihat-font-scale', '2');
  await settle();
  assert.deepEqual(env.remote.videos.data, { v: 2, subscribed: ['k'] });
  assert.equal(env.puts.some(([key]) => key.includes('tesbihat')), false);
});

test('çıkışta ve başka hesaba geçişte bu cihazdaki kişisel kayıtlar silinir', async () => {
  const env = createEnvironment({
    account: { _id: 'u1' },
    meta: { accountId: 'u1', keys: {} },
    local: { 'rotakip:videos:v1': { v: 2, liked: [{ id: 'a' }] }, 'rotakip:tesbihat-font-scale': 2 },
    remoteItems: {}
  });
  await settle();
  env.setAccount({ status: 'signed-out', account: null, groups: [] });
  await settle();
  assert.equal(env.storage.getItem('rotakip:videos:v1'), null);
  assert.equal(env.storage.getItem('rotakip:tesbihat-font-scale'), '2');
  assert.equal(JSON.parse(env.storage.getItem('rotakip:account-sync')).accountId, null);

  // İnternet yokken ('offline') kayıtlar korunur.
  const offline = createEnvironment({
    account: { _id: 'u1' },
    meta: { accountId: 'u1', keys: {} },
    local: { 'rotakip:videos:v1': { v: 2 } }
  });
  offline.setAccount({ status: 'offline', account: null, groups: [] });
  await settle();
  assert.notEqual(offline.storage.getItem('rotakip:videos:v1'), null);
});
