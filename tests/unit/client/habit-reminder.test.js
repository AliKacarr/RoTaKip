'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { ACCOUNT_DATA_LIMITS, MAX_ACCOUNT_GROUPS } = require('../../../src/server/modules/accounts/account.models');

const root = path.join(__dirname, '../../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const source = read('src/client/features/readings/okumalar-reminder.js');

function setup({ bridge, signedIn = true } = {}) {
  const classes = new Set(['fa-regular', 'fa-bell']);
  const icon = { classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) } };
  const button = { hidden: true, title: '', setAttribute() {}, querySelector: () => icon };
  const window = {
    groupid: 'okur',
    RoTaKipHabitReminders: bridge,
    localStorage: { getItem: () => null, setItem() {} },
    addEventListener() {}
  };
  const document = {
    visibilityState: 'visible',
    addEventListener() {},
    getElementById: id => (id === 'okumalarReminderButton' ? button : null)
  };
  const LocalStorageManager = { getCurrentUserInfo: () => (signedIn ? { userId: '1' } : null) };
  vm.runInNewContext(source, { window, document, LocalStorageManager, JSON, Object, Date });
  return { button, classes, window };
}

const phone = groups => ({ status: async () => ({ groups, exact: true, canNotify: true }) });

test('zil yalnız hatırlatmayı bilen uygulamada ve giriş yapmış üyede görünür', async () => {
  const site = setup();
  await site.window.RoTaKipReminder.load();
  assert.equal(site.button.hidden, true);

  const guest = setup({ bridge: phone({}), signedIn: false });
  await guest.window.RoTaKipReminder.load();
  assert.equal(guest.button.hidden, true);

  const member = setup({ bridge: phone({}) });
  await member.window.RoTaKipReminder.load();
  assert.equal(member.button.hidden, false);
});

test('zil yalnız bu grubun hatırlatması açıkken doludur ve saatini söyler', async () => {
  const other = setup({ bridge: phone({ baska: { time: '20:00', text: 'x' } }) });
  await other.window.RoTaKipReminder.load();
  assert.ok(other.classes.has('fa-regular') && !other.classes.has('fa-solid'));

  const active = setup({ bridge: phone({ okur: { time: '21:30', text: 'x' } }) });
  await active.window.RoTaKipReminder.load();
  assert.ok(active.classes.has('fa-solid') && !active.classes.has('fa-regular'));
  assert.match(active.button.title, /21:30/);
});

test('saat ve metin hesaba eşitlenir; en çok grupla sınırın altında kalır', () => {
  assert.match(read('src/client/shared/account-sync.js'), /'rotakip:habit-reminders': \{ remote: 'habit-reminders'/);
  const full = Object.fromEntries(Array.from({ length: MAX_ACCOUNT_GROUPS }, (_, index) => [
    `${'ğ'.repeat(40)}${index}`, { time: '21:00', text: 'ş'.repeat(120), at: 1798848000000 }
  ]));
  assert.ok(Buffer.byteLength(JSON.stringify(full)) < ACCOUNT_DATA_LIMITS['habit-reminders']);
});

test('yerel taraf: alıcı dışa kapalıdır, grup kimliği ve metin sınırı siteyle aynıdır', () => {
  const java = read('mobile/android/app/src/main/java/net/rotakip/app/HabitReminders.java');
  const pattern = read('src/server/shared/group-id.js').match(/GROUP_ID_PATTERN = \/\^(.+)\$\//)[1];
  assert.ok(java.includes(`matches("${pattern.replaceAll('\\', '\\\\')}")`));
  assert.equal(java.match(/MAX_TEXT_LENGTH = (\d+)/)[1], source.match(/MAX_LENGTH = (\d+)/)[1]);
  assert.match(read('mobile/android/app/src/main/AndroidManifest.xml'), /android:name="\.HabitReminderReceiver"\s+android:exported="false"/);
});
