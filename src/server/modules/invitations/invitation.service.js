'use strict';

const { generateInviteCode, normalizeInviteCode } = require('./invite-code');

// Gruba katılmanın üç yolu ortak kurallarla çalışır:
//   1) Yönetici var olan bir hesabı kullanıcı adıyla davet eder (group_invitations); kişi kabul eder.
//   2) Kişi katılma isteği gönderir (jointogroups); yönetici onaylar.
//   3) Yöneticinin paylaştığı süreli grup linkiyle (/katil/<kod>) giriş yapmış kişi onaysız katılır.
// Davet edilmiş kişi istek gönderirse ya da isteği olan kişi davet edilirse doğrudan üye olur.
function createInvitationService({
  GroupInvitation,
  GroupLink,
  JoinRequest,
  UserGroup,
  activeUserQuery,
  getGroupCollections,
  isActiveUser,
  membershipService
}) {
  async function membershipStatus(groupId, accountId) {
    const id = String(accountId);
    const [member, invitation, request] = await Promise.all([
      membershipService.getMembership(groupId, id),
      GroupInvitation.findOne({ groupId, accountId: id }).lean(),
      JoinRequest.findOne({ groupId, accountId: id, status: 'pending' }).lean()
    ]);
    return {
      member: member ? { authority: member.authority, active: isActiveUser(member) } : null,
      invitation: invitation ? { _id: String(invitation._id), invitedByName: invitation.invitedByName || '' } : null,
      request: request ? { _id: String(request._id), createdAt: request.createdAt } : null
    };
  }

  // Hesabı gruba ekler; o grup için bekleyen davet ve istekleri temizler.
  async function joinGroup(groupId, account) {
    const member = await membershipService.addMember(groupId, account);
    await Promise.all([
      GroupInvitation.deleteMany({ groupId, accountId: String(account._id) }),
      JoinRequest.deleteMany({ groupId, accountId: String(account._id) })
    ]);
    return member;
  }

  function isLinkExpired(link) {
    return Boolean(link?.expiresAt && new Date(link.expiresAt).getTime() <= Date.now());
  }

  async function findLink(rawCode) {
    const code = normalizeInviteCode(rawCode);
    if (!code) return null;
    const link = await GroupLink.findOne({ code }).lean();
    return link && !isLinkExpired(link) ? link : null;
  }

  async function createLink(groupId, { days, createdBy }) {
    const expiresAt = days > 0 ? new Date(Date.now() + days * 24 * 60 * 60 * 1000) : null;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = generateInviteCode();
      try {
        return await GroupLink.findOneAndUpdate(
          { groupId },
          { $set: { code, createdBy, createdAt: new Date(), expiresAt, uses: 0 } },
          { upsert: true, returnDocument: 'after' }
        ).lean();
      } catch (error) {
        if (error?.code !== 11000) throw error;
      }
    }
    throw new Error('Benzersiz davet linki üretilemedi');
  }

  async function groupSummary(groupId) {
    const group = await UserGroup.findOne({ groupId }).select('groupId groupName groupImage description visibility amountType').lean();
    if (!group) return null;
    const memberCount = await getGroupCollections(groupId).users.countDocuments(activeUserQuery());
    return {
      groupId: group.groupId,
      groupName: group.groupName,
      groupImage: group.groupImage || null,
      description: group.description || '',
      visibility: group.visibility || 'public',
      memberCount
    };
  }

  // Grup silinince o gruba ait davetler, link ve istekler de silinir.
  async function cleanupGroup(groupId) {
    await Promise.all([
      GroupInvitation.deleteMany({ groupId }),
      GroupLink.deleteMany({ groupId }),
      JoinRequest.deleteMany({ groupId })
    ]);
  }

  return {
    invitationService: {
      cleanupGroup,
      createLink,
      findLink,
      groupSummary,
      isLinkExpired,
      joinGroup,
      membershipStatus
    }
  };
}

module.exports = {
  createInvitationService
};
