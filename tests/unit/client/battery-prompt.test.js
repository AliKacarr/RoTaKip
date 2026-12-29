'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SOURCE = fs.readFileSync(path.join(__dirname, '../../../src/client/features/tesbihat/tesbihat-battery.js'), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const settle = () => new Promise(resolve => { setImmediate(resolve); });

// Klasik betik, sahte köprü ve sayfayla yüklenir. `tick` bekleyen süreyi doldurur, `emit` olay yayar.
function load({ health = {}, widgets = {}, daily = false, stored = null, available = true } = {}) {
  const items = new Map(stored === null ? [] : [['rotakip:battery-prompt', String(stored)]]);
  const listeners = {};
  const env = { items, health: { alertsEnabled: false, statusBar: false, backgroundRestricted: true, ...health }, sheets: [], toasts: [], opened: [], timer: null, home: true, overlay: false };
  const listen = (type, listener) => { listeners[type] = listener; };
  const element = () => ({ hidden: true, textContent: '', addEventListener(_type, listener) { this.click = listener; } });
  const ns = {
    health: { isAvailable: () => available },
    readStorage: key => items.get(key) ?? null,
    writeStorage: (key, value) => items.set(key, String(value)),
    toast: message => env.toasts.push(message),
    openSheet({ title, render, onClose }) {
      const parts = {};
      const sheet = { title, open: true, parts, body: { innerHTML: '', querySelector: selector => (parts[selector] ||= element()) } };
      sheet.close = () => { sheet.open = false; onClose(); };
      render(sheet.body, sheet.close);
      env.sheets.push(sheet);
      return sheet.close;
    }
  };
  const window = {
    RoTaKipTesbihat: ns,
    RoTaKipPrayerWidget: {
      health: async () => env.health,
      status: async () => widgets,
      openHealthSetting: async target => { env.opened.push(target); return true; }
    },
    RoTaKipLocalNotifications: { isEnabled: () => daily },
    escapeHtml: value => String(value),
    addEventListener: listen,
    setTimeout: callback => { env.timer = callback; return 1; },
    clearTimeout: () => { env.timer = null; }
  };
  const document = {
    visibilityState: 'visible',
    addEventListener: listen,
    querySelector: selector => (selector.startsWith('.location-prompt') ? env.overlay : env.home) || null
  };
  vm.runInNewContext(SOURCE, { window, document, Date });
  env.battery = ns.battery;
  env.tick = async () => { const run = env.timer; env.timer = null; await run?.(); await settle(); };
  env.emit = async type => { listeners[type](); await settle(); };
  return env;
}

async function start(options) {
  const env = load(options);
  env.battery.start();
  await env.tick();
  return env;
}

test('pil paneli yalnız arka plan kısıtlıysa ve etkilenen bir özellik kullanılıyorsa çıkar', async () => {
  assert.equal((await start({ health: { alertsEnabled: true } })).sheets.length, 1);
  assert.equal((await start({ health: { statusBar: true } })).sheets[0].title, 'Namaz vakti eski kalabilir');
  assert.equal((await start({ widgets: { mini: 1 } })).sheets.length, 1);
  assert.equal((await start({ daily: true })).sheets.length, 1);
  assert.equal((await start({ widgets: { tefekkur: 2 } })).sheets.length, 0);
  // Pil optimizasyonunun açık olması tek başına yetmez.
  assert.equal((await start({ health: { alertsEnabled: true, backgroundRestricted: false, batteryOptimized: true } })).sheets.length, 0);
  assert.equal((await start({ available: false, health: { alertsEnabled: true } })).sheets.length, 0);
});

test('pil paneli erteleme süresinde ve "Bir daha gösterme"den sonra çıkmaz', async () => {
  const health = { alertsEnabled: true };
  assert.equal((await start({ health, stored: Date.now() + 60000 })).sheets.length, 0);
  assert.equal((await start({ health, stored: Date.now() - 60000 })).sheets.length, 1);
  assert.equal((await start({ health, stored: 'never' })).sheets.length, 0);

  const env = await start({ health });
  assert.ok(Number(env.items.get('rotakip:battery-prompt')) > Date.now() + 6 * 24 * 60 * 60 * 1000);
  env.sheets[0].parts['[data-battery-mute]'].click();
  assert.equal(env.sheets[0].open, false);
  assert.equal(env.items.get('rotakip:battery-prompt'), 'never');
});

test('pil paneli başka pencere açıkken bekler, Tesbihat ana ekranı görünmüyorsa çıkmaz', async () => {
  // Bildirimler penceresi kapalıyken de sayfada (gizli) durur; paneli bekletmemeli.
  assert.match(SOURCE, /\.tesbihat-dialog-backdrop:not\(\[hidden\]\)/);
  const env = load({ health: { alertsEnabled: true } });
  env.overlay = true;
  env.battery.start();
  await env.tick();
  assert.equal(env.sheets.length, 0);
  env.overlay = false;
  await env.tick();
  assert.equal(env.sheets.length, 1);

  const away = load({ health: { alertsEnabled: true } });
  away.home = false;
  away.battery.start();
  await away.tick();
  assert.equal(away.sheets.length, 0);
  away.home = true;
  await away.emit('rotakip:primary-content-ready');
  await away.tick();
  assert.equal(away.sheets.length, 1);
});

test('ayarlardan dönünce kısıtlama kalktıysa panel kapanır, sürüyorsa uyarı yazılır', async () => {
  const env = await start({ health: { alertsEnabled: true } });
  const [sheet] = env.sheets;
  // Ayar açılmadan uygulamaya dönmek (ör. telefon kilidi) bir şey yazmaz.
  await env.emit('visibilitychange');
  assert.equal(sheet.parts['.tesbihat-battery-note'].hidden, true);
  sheet.parts['[data-battery-open]'].click();
  await settle();
  assert.deepEqual(env.opened, ['battery']);
  await env.emit('visibilitychange');
  assert.equal(sheet.open, true);
  assert.equal(sheet.parts['.tesbihat-battery-note'].hidden, false);
  env.health = { ...env.health, backgroundRestricted: false };
  await env.emit('visibilitychange');
  assert.equal(sheet.open, false);
  assert.deepEqual(env.toasts, ['Pil ayarı düzeltildi.']);
  assert.equal(env.battery.isSilenced(), false);
});

test('pil adımları telefonun markasına göre yazılır', () => {
  const { battery } = load();
  const texts = manufacturer => plain(battery.steps(manufacturer)).map(step => step.text).join(' ');
  assert.match(texts('Xiaomi'), /Kısıtlama yok[\s\S]*Otomatik başlatma/);
  assert.match(texts('samsung'), /Kısıtlanmamış/);
  assert.doesNotMatch(texts('samsung'), /Otomatik başlatma/);
});
