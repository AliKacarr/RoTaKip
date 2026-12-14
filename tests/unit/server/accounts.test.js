'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const {
  suggestUsernameBase,
  usernameKey,
  validateLegacyUsername,
  validateNewUsername
} = require('../../../src/server/modules/accounts/account-username');
const { buildAccountMigrationPlan } = require('../../../src/server/modules/accounts/account-migration');
const { publicAccount, validateNewPassword } = require('../../../src/server/modules/accounts/account.service');
const { createAuthMiddleware } = require('../../../src/server/modules/auth/auth.middleware');

const oid = () => new mongoose.Types.ObjectId();

test('kullanıcı adı anahtarı büyük/küçük harf ve Türkçe İ farkını yok sayar', () => {
  assert.equal(usernameKey('  Ali.Veli '), 'ali.veli');
  assert.equal(usernameKey('İsmail'), usernameKey('ismail'));
  assert.equal(usernameKey('ISMAIL'), 'ismail');
  assert.notEqual(usernameKey('ışık'), usernameKey('isik'));
});

test('yeni kullanıcı adı e-posta biçimini, @ işaretini ve ayrılmış adları reddeder', () => {
  assert.equal(validateNewUsername('ali.kacar'), null);
  assert.equal(validateNewUsername('okur_23'), null);
  assert.match(validateNewUsername('ali@gmail.com'), /@/);
  assert.match(validateNewUsername('Ali'), /küçük harf/);
  assert.match(validateNewUsername('ab'), /3-30/);
  assert.match(validateNewUsername('.ali'), /nokta/);
  assert.match(validateNewUsername('ali..veli'), /art arda/);
  assert.match(validateNewUsername('admin'), /kullanılamaz/);
  // Eski formlar serbest metin gönderir ama @ yine yasaktır.
  assert.equal(validateLegacyUsername('Ayşe Yılmaz'), null);
  assert.match(validateLegacyUsername('ayse@site.com'), /@/);
});

test('Google e-postasından kurallara uyan kullanıcı adı tabanı türetilir', () => {
  assert.equal(suggestUsernameBase('Şükrü.Öztürk@gmail.com'), 'sukru.ozturk');
  assert.equal(suggestUsernameBase('ab@x.com'), 'okurab');
  assert.equal(validateNewUsername(suggestUsernameBase('çağrı--ışık__99@x.com')), null);
});

test('yeni şifre en az 8 karakter, en fazla 72 bayt olmalıdır', () => {
  assert.equal(validateNewPassword('12345678'), null);
  assert.match(validateNewPassword('1234567'), /en az 8/);
  assert.match(validateNewPassword('ş'.repeat(40)), /en fazla/);
});

test('istemciye dönen hesap şifre özeti ve Google kimliği taşımaz', () => {
  const account = publicAccount({
    _id: oid(), username: 'ali', passwordHash: 'x', googleSub: '123', groups: [{ groupId: 'a' }]
  });
  assert.equal(account.hasPassword, true);
  assert.equal(account.hasGoogle, true);
  assert.deepEqual(account.groupIds, ['a']);
  assert.equal('passwordHash' in account, false);
  assert.equal('googleSub' in account, false);
});

test('göç planı her üyeliği _id korunarak ayrı hesap yapar, şifre özetini taşır', () => {
  const aliId = oid();
  const veliId = oid();
  const legacyHash = ['bcrypt', 'ozeti', 'yerine'].join('-');
  const plan = buildAccountMigrationPlan({
    groups: [
      { groupId: 'a', users: [{ _id: aliId, username: 'ali', userpassword: legacyHash, name: 'Ali', authority: 'admin' }] },
      { groupId: 'b', users: [{ _id: veliId, username: 'veli', userpassword: null, name: 'Veli' }] }
    ]
  });
  assert.equal(plan.accountsToInsert.length, 2);
  const ali = plan.accountsToInsert.find(account => account._id === aliId);
  assert.equal(ali.passwordHash, legacyHash);
  assert.equal(ali.usernameLower, 'ali');
  assert.deepEqual(ali.groups.map(group => group.groupId), ['a']);
  assert.equal('siteRole' in ali, false);
  assert.deepEqual(ali.migratedFrom, { groupId: 'a' });
  assert.equal(plan.accountsToInsert.find(account => account._id === veliId).passwordHash, null);
  assert.equal(plan.stats.withoutPassword, 1);
});

test('göçte büyük/küçük harf çakışmasında son giriş yapan adı korur, diğerine sonek eklenir', () => {
  const recent = oid();
  const old = oid();
  const plan = buildAccountMigrationPlan({
    groups: [
      { groupId: 'a', users: [{ _id: old, username: 'Ali', lastLoginDate: '2025-01-01' }] },
      { groupId: 'b', users: [{ _id: recent, username: 'ali', lastLoginDate: '2026-12-01' }] }
    ]
  });
  assert.equal(plan.accountsToInsert.find(account => account._id === recent).username, 'ali');
  assert.equal(plan.accountsToInsert.find(account => account._id === old).username, 'Ali_2');
  assert.deepEqual(plan.renamed.map(item => item.to), ['Ali_2']);
});

test('göç yeniden çalıştırılabilir; aynı _id iki grupta ise tek hesap olur', () => {
  const shared = oid();
  const existing = oid();
  const plan = buildAccountMigrationPlan({
    groups: [
      { groupId: 'a', users: [{ _id: shared, username: 'ayse' }, { _id: existing, username: 'fatma' }] },
      { groupId: 'b', users: [{ _id: shared, username: 'ayse2' }] }
    ],
    existingAccounts: [{ _id: existing, usernameLower: 'fatma', groups: [] }]
  });
  assert.equal(plan.accountsToInsert.length, 1);
  assert.deepEqual(plan.accountsToInsert[0].groups.map(group => group.groupId).sort(), ['a', 'b']);
  assert.deepEqual(plan.sharedIds, [{ accountId: String(shared), groupId: 'b' }]);
  assert.deepEqual(plan.groupAdditions.map(item => [item.accountId, item.groupId]), [[String(existing), 'a']]);
});

function createSessionRequest(session) {
  return {
    params: {},
    body: {},
    query: {},
    session: { ...session, save: callback => callback(null) }
  };
}

function createMiddleware({ accounts = new Map(), memberships = new Map() } = {}) {
  return createAuthMiddleware({
    JoinRequest: {},
    SITE_ACTIVITY_ADMIN_GROUP_ID: 'site',
    UserGroup: {},
    accountService: {
      findAccountById: async id => accounts.get(String(id)) || null,
      recordAccountLogin: async () => {}
    },
    getAuthGroupId: req => req.params.groupId,
    isSafeGroupId: groupId => /^[a-z0-9-]+$/.test(groupId),
    membershipService: {
      getActiveMembership: async (groupId, accountId) => memberships.get(`${groupId}:${accountId}`) || null
    }
  });
}

test('eski tek gruplu oturum hesaba dönüşür, çok gruplu oturum yeniden giriş ister', async () => {
  const id = String(oid());
  const middleware = createMiddleware({ accounts: new Map([[id, { _id: id }]]) });

  const single = createSessionRequest({ memberships: { a: { userId: id, authority: 'member' } } });
  assert.equal(await middleware.resolveSessionAccountId(single), id);
  assert.equal(single.session.memberships, undefined);

  const multiple = createSessionRequest({ memberships: { a: { userId: id }, b: { userId: String(oid()) } } });
  assert.equal(await middleware.resolveSessionAccountId(multiple), null);
  assert.equal(multiple.session.memberships, undefined);
});

test('grup yetkisi her istekte üyelikten okunur; üye olmayan hesap 401 NOT_MEMBER alır', async () => {
  const id = String(oid());
  const middleware = createMiddleware({
    accounts: new Map([[id, { _id: id }]]),
    memberships: new Map([[`a:${id}`, { authority: 'admin', visibility: 'aktif' }]])
  });
  const respond = () => ({
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  });

  const member = createSessionRequest({ accountId: id });
  member.params.groupId = 'a';
  let passed = false;
  await middleware.requireGroupAdmin(member, respond(), () => { passed = true; });
  assert.equal(passed, true);
  assert.deepEqual(
    { userId: member.auth.userId, authority: member.auth.authority, groupId: member.auth.groupId },
    { userId: id, authority: 'admin', groupId: 'a' }
  );

  const outsider = createSessionRequest({ accountId: id });
  outsider.params.groupId = 'b';
  const response = respond();
  await middleware.requireGroupAuth(outsider, response, () => assert.fail('geçmemeli'));
  assert.equal(response.statusCode, 401);
  assert.equal(response.body.code, 'NOT_MEMBER');

  const guest = createSessionRequest({});
  guest.params.groupId = 'a';
  const guestResponse = respond();
  await middleware.requireGroupAuth(guest, guestResponse, () => assert.fail('geçmemeli'));
  assert.equal(guestResponse.body.code, 'AUTH_REQUIRED');
});

test('kullanıcı adı 3 günde bir değiştirilebilir; otomatik verilen ad bu sınıra takılmaz', async () => {
  const { createAccountService, USERNAME_CHANGE_COOLDOWN_MS, usernameNextChangeAt } = require('../../../src/server/modules/accounts/account.service');
  const now = Date.now();
  assert.equal(usernameNextChangeAt({ usernameChangedAt: null }, now), null);
  assert.equal(usernameNextChangeAt({ usernameChangedAt: new Date(now - USERNAME_CHANGE_COOLDOWN_MS - 1000) }, now), null);
  assert.equal(usernameNextChangeAt({ usernameChangedAt: new Date(now - 1000), usernamePending: true }, now), null);
  const next = usernameNextChangeAt({ usernameChangedAt: new Date(now - 1000) }, now);
  assert.equal(next.getTime(), now - 1000 + USERNAME_CHANGE_COOLDOWN_MS);

  const accountId = new mongoose.Types.ObjectId();
  const base = { _id: accountId, username: 'ali', usernameLower: 'ali', name: 'Ali', groups: [] };
  const makeService = account => createAccountService({
    Account: {
      findById: () => ({ lean: async () => account }),
      findByIdAndUpdate: (_id, { $set }) => ({ lean: async () => ({ ...account, ...$set }) })
    },
    getGroupCollections: () => ({ users: { updateOne: async () => ({}) } })
  }).accountService.updateAccountProfile(accountId, { username: 'ali.yeni' });

  await assert.rejects(
    () => makeService({ ...base, usernameChangedAt: new Date(now - 60 * 1000) }),
    error => error.code === 'USERNAME_COOLDOWN' && error.status === 429
  );
  const updated = await makeService({ ...base, usernameChangedAt: new Date(now - USERNAME_CHANGE_COOLDOWN_MS - 1000) });
  assert.equal(updated.account.username, 'ali.yeni');
});
