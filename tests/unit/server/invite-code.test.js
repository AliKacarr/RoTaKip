'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  generateInviteCode,
  hashInviteCode,
  normalizeInviteCode
} = require('../../../src/server/modules/invitations/invite-code');
const { registerInvitationRoutes } = require('../../../src/server/modules/invitations/invitation.routes');

test('davet kodu 8 karakterdir ve karıştırılan harf/rakam içermez', () => {
  for (let index = 0; index < 200; index += 1) {
    const code = generateInviteCode();
    assert.match(code, /^[A-HJ-NP-Z2-9]{8}$/);
  }
});

test('yazılan kod boşluk, tire ve küçük harften arındırılır; geçersiz biçim reddedilir', () => {
  assert.equal(normalizeInviteCode(' abcd-2345 '), 'ABCD2345');
  assert.equal(normalizeInviteCode('abcd 2345'), 'ABCD2345');
  assert.equal(normalizeInviteCode('ABCD234'), null);
  assert.equal(normalizeInviteCode('ABCD23450'), null);
  assert.equal(normalizeInviteCode('ABCD1234'), null);
  assert.equal(normalizeInviteCode({ $ne: '' }), null);
  // Kod sistemine geçmeden paylaşılmış bağlantı belirteçleri süreleri dolana kadar çalışır.
  const legacy = 'a'.repeat(32);
  assert.equal(normalizeInviteCode(legacy), legacy);
  assert.equal(hashInviteCode('ABCD2345'), hashInviteCode(normalizeInviteCode('abcd-2345')));
});

function setupInvitationRoutes({ invites = [], groups = [], users = [] } = {}) {
  const routes = new Map();
  const register = method => (routePath, ...handlers) => routes.set(`${method} ${routePath}`, handlers.at(-1));
  const app = { get: register('GET'), post: register('POST'), put: register('PUT'), delete: register('DELETE') };
  const created = [];
  const deleted = [];
  const lean = value => ({ lean: async () => value });
  const Invite = {
    findOne: query => lean(invites.find(invite => invite.inviteTokenHash === query.inviteTokenHash
      && (!query.groupId || invite.groupId === query.groupId)
      && invite.expiresAt > query.expiresAt.$gt) || null),
    exists: async query => invites.some(invite => invite.inviteTokenHash === query.inviteTokenHash),
    deleteMany: async query => { deleted.push(query); },
    create: async document => { created.push(document); return document; }
  };
  registerInvitationRoutes(app, {
    INVITE_TTL_MS: 7 * 24 * 60 * 60 * 1000,
    Invite,
    UserGroup: { findOne: query => lean(groups.find(group => group.groupId === query.groupId) || null) },
    activeUserQuery: () => ({}),
    getGroupCollections: () => ({
      users: { findOne: query => lean(users.find(user => String(user._id) === String(query._id)) || null) }
    }),
    isSafeGroupId: groupId => /^[a-z0-9-]+$/.test(groupId),
    upload: { single: () => (_req, _res, next) => next() }
  });
  return { routes, created, deleted };
}

function createResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

test('davet kodu grubu bilmeden çözülür ve süresi dolmuş kod kabul edilmez', async () => {
  const future = new Date(Date.now() + 60_000);
  const past = new Date(Date.now() - 60_000);
  const { routes } = setupInvitationRoutes({
    invites: [
      { inviteTokenHash: hashInviteCode('ABCD2345'), groupId: 'okuma', userId: 'u1', expiresAt: future },
      { inviteTokenHash: hashInviteCode('WXYZ2345'), groupId: 'okuma', userId: 'u1', expiresAt: past }
    ],
    groups: [{ groupId: 'okuma', groupName: 'Okuma Grubu', groupImage: '/img.webp' }],
    users: [{ _id: 'u1', name: 'Ayşe' }]
  });
  const resolve = routes.get('POST /api/invite-code/resolve');

  const ok = createResponse();
  await resolve({ body: { code: 'abcd 2345' } }, ok);
  assert.equal(ok.statusCode, 200);
  assert.deepEqual(ok.body, { success: true, groupId: 'okuma', groupName: 'Okuma Grubu', groupImage: '/img.webp', name: 'Ayşe' });

  const expired = createResponse();
  await resolve({ body: { code: 'WXYZ2345' } }, expired);
  assert.equal(expired.statusCode, 404);

  const malformed = createResponse();
  await resolve({ body: { code: 'kısa' } }, malformed);
  assert.equal(malformed.statusCode, 400);
});

test('yönetici kod oluşturunca üyenin eski kodları silinir ve yalnız özet saklanır', async () => {
  const { routes, created, deleted } = setupInvitationRoutes({
    groups: [{ groupId: 'okuma', groupName: 'Okuma Grubu' }],
    users: [{ _id: 'u1', name: 'Ayşe' }]
  });
  const res = createResponse();
  await routes.get('POST /api/create-invite/:groupId')({ params: { groupId: 'okuma' }, body: { userId: 'u1' } }, res);

  assert.equal(res.statusCode, 200);
  assert.match(res.body.inviteCode, /^[A-HJ-NP-Z2-9]{8}$/);
  assert.equal(res.body.userName, 'Ayşe');
  assert.deepEqual(deleted, [{ groupId: 'okuma', userId: 'u1' }]);
  assert.equal(created.length, 1);
  assert.equal(created[0].inviteTokenHash, hashInviteCode(res.body.inviteCode));
  assert.equal(JSON.stringify(created[0]).includes(res.body.inviteCode), false);
});
