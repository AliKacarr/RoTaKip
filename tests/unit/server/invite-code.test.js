'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  generateInviteCode,
  normalizeInviteCode
} = require('../../../src/server/modules/invitations/invite-code');
const { createInvitationService } = require('../../../src/server/modules/invitations/invitation.service');

test('grup link kodu 8 karakterdir ve karıştırılan harf/rakam içermez', () => {
  for (let index = 0; index < 200; index += 1) {
    assert.match(generateInviteCode(), /^[A-HJ-NP-Z2-9]{8}$/);
  }
});

test('yazılan kod ya da yapıştırılan /katil/ linki tek biçime getirilir; geçersiz biçim reddedilir', () => {
  assert.equal(normalizeInviteCode(' abcd-2345 '), 'ABCD2345');
  assert.equal(normalizeInviteCode('abcd 2345'), 'ABCD2345');
  assert.equal(normalizeInviteCode('https://rotakip.net/katil/abcd2345?x=1'), 'ABCD2345');
  assert.equal(normalizeInviteCode('ABCD234'), null);
  assert.equal(normalizeInviteCode('ABCD23450'), null);
  assert.equal(normalizeInviteCode('ABCD1234'), null);
  assert.equal(normalizeInviteCode('a'.repeat(32)), null);
  assert.equal(normalizeInviteCode({ $ne: '' }), null);
});

// Mongoose modellerinin kullanılan kısmını taklit eden küçük bellek içi koleksiyon.
function fakeCollection(initial = []) {
  const docs = initial.map(doc => ({ ...doc }));
  const matches = (doc, filter) => Object.entries(filter).every(([key, value]) => {
    if (value && typeof value === 'object' && '$ne' in value) return String(doc[key]) !== String(value.$ne);
    return String(doc[key]) === String(value);
  });
  return {
    docs,
    findOne: filter => ({ lean: async () => docs.find(doc => matches(doc, filter)) || null }),
    deleteMany: async filter => {
      for (let index = docs.length - 1; index >= 0; index -= 1) {
        if (matches(docs[index], filter)) docs.splice(index, 1);
      }
    },
    findOneAndUpdate: (filter, update) => ({
      lean: async () => {
        let doc = docs.find(item => matches(item, filter));
        if (!doc) {
          doc = { ...filter };
          docs.push(doc);
        }
        Object.assign(doc, update.$set || {});
        return doc;
      }
    })
  };
}

function setup({ members = {}, invitations = [], requests = [], links = [] } = {}) {
  const added = [];
  const GroupInvitation = fakeCollection(invitations);
  const JoinRequest = fakeCollection(requests);
  const GroupLink = fakeCollection(links);
  const membershipService = {
    getMembership: async (groupId, accountId) => members[`${groupId}:${accountId}`] || null,
    addMember: async (groupId, account) => {
      added.push([groupId, String(account._id)]);
      return { _id: account._id, authority: 'member' };
    }
  };
  const { invitationService } = createInvitationService({
    GroupInvitation,
    GroupLink,
    JoinRequest,
    UserGroup: {},
    activeUserQuery: () => ({}),
    getGroupCollections: () => ({}),
    isActiveUser: member => member.visibility !== 'pasif',
    membershipService
  });
  return { invitationService, added, GroupInvitation, JoinRequest, GroupLink };
}

test('üyelik durumu: üye, davetli ve istek bekleyen ayrı ayrı bildirilir', async () => {
  const { invitationService } = setup({
    members: { 'a:1': { authority: 'admin', visibility: 'aktif' }, 'a:2': { authority: 'member', visibility: 'pasif' } },
    invitations: [{ _id: 'i1', groupId: 'a', accountId: '3', invitedByName: 'Ali' }],
    requests: [{ _id: 'r1', groupId: 'a', accountId: '4', status: 'pending' }]
  });
  assert.deepEqual((await invitationService.membershipStatus('a', '1')).member, { authority: 'admin', active: true });
  assert.deepEqual((await invitationService.membershipStatus('a', '2')).member, { authority: 'member', active: false });
  assert.equal((await invitationService.membershipStatus('a', '3')).invitation.invitedByName, 'Ali');
  assert.equal((await invitationService.membershipStatus('a', '4')).request._id, 'r1');
  assert.deepEqual(await invitationService.membershipStatus('a', '5'), { member: null, invitation: null, request: null });
});

test('gruba katılınca o grup için bekleyen davet ve istekler silinir, diğer gruplarınki kalır', async () => {
  const { invitationService, added, GroupInvitation, JoinRequest } = setup({
    invitations: [{ groupId: 'a', accountId: '7' }, { groupId: 'b', accountId: '7' }],
    requests: [{ groupId: 'a', accountId: '7', status: 'pending' }]
  });
  await invitationService.joinGroup('a', { _id: '7' });
  assert.deepEqual(added, [['a', '7']]);
  assert.deepEqual(GroupInvitation.docs.map(doc => doc.groupId), ['b']);
  assert.equal(JoinRequest.docs.length, 0);
});

test('süresi dolmuş grup linki bulunmaz; süresiz link geçerlidir; yeni link eskisinin yerini alır', async () => {
  const { invitationService, GroupLink } = setup({
    links: [
      { groupId: 'a', code: 'ABCD2345', expiresAt: new Date(Date.now() - 1000) },
      { groupId: 'b', code: 'EFGH2345', expiresAt: null }
    ]
  });
  assert.equal(await invitationService.findLink('abcd-2345'), null);
  assert.equal((await invitationService.findLink('/katil/efgh2345')).groupId, 'b');

  const link = await invitationService.createLink('b', { days: 7, createdBy: '1' });
  assert.notEqual(link.code, 'EFGH2345');
  assert.equal(GroupLink.docs.filter(doc => doc.groupId === 'b').length, 1);
  const days = (new Date(link.expiresAt).getTime() - Date.now()) / 86400000;
  assert.ok(days > 6.9 && days <= 7);
  assert.equal((await invitationService.createLink('b', { days: 0 })).expiresAt, null);
});
