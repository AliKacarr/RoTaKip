'use strict';

const mongoose = require('mongoose');

// Yöneticinin var olan bir hesabı gruba daveti. Kişi Sayfam'da kabul eder ya da reddeder.
// 30 gün sonra TTL ile silinir. Aynı gruba aynı hesap için tek davet olur.
const GROUP_INVITATION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const groupInvitationSchema = new mongoose.Schema({
  groupId: { type: String, required: true },
  accountId: { type: String, required: true },
  invitedBy: { type: String, default: null },
  invitedByName: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, default: () => new Date(Date.now() + GROUP_INVITATION_TTL_MS) }
});
groupInvitationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'ttl_expires_at' });
groupInvitationSchema.index({ groupId: 1, accountId: 1 }, { unique: true, name: 'uniq_group_account' });
groupInvitationSchema.index({ accountId: 1, createdAt: -1 }, { name: 'idx_account' });

// Grubun paylaşılabilir davet linki (/katil/<kod>): giriş yapmış kişi linkle onaysız katılır.
// Grup başına tek link; yenilenince eski kod geçersiz olur. Kod yöneticinin sonradan yeniden
// kopyalayabilmesi için açık tutulur (kişiye değil gruba özeldir). expiresAt boşsa süresizdir.
const groupLinkSchema = new mongoose.Schema({
  groupId: { type: String, required: true },
  code: { type: String, required: true },
  createdBy: { type: String, default: null },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, default: null },
  uses: { type: Number, default: 0 }
});
groupLinkSchema.index({ groupId: 1 }, { unique: true, name: 'uniq_group' });
groupLinkSchema.index({ code: 1 }, { unique: true, name: 'uniq_code' });
groupLinkSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'ttl_expires_at' });

const GroupInvitation = mongoose.models.GroupInvitation
  || mongoose.model('GroupInvitation', groupInvitationSchema, 'group_invitations');
const GroupLink = mongoose.models.GroupLink || mongoose.model('GroupLink', groupLinkSchema, 'group_links');

// Link süresi seçenekleri (gün; 0 = süresiz).
const GROUP_LINK_DURATIONS = Object.freeze([1, 7, 30, 0]);

module.exports = {
  GROUP_INVITATION_TTL_MS,
  GROUP_LINK_DURATIONS,
  GroupInvitation,
  GroupLink
};
