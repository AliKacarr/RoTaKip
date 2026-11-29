'use strict';

const mongoose = require('mongoose');

// Üyeye özel davet kodu — kodun kendisi değil SHA-256 özeti (inviteTokenHash) saklanır.
// expiresAt dolunca MongoDB TTL ile silinir (expireAfterSeconds: 0).
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const inviteSchema = new mongoose.Schema({
  inviteTokenHash: String,
  userId: String,
  userName: String,
  groupId: String,
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, default: () => new Date(Date.now() + INVITE_TTL_MS) } // 7 gün sonra
});
inviteSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
inviteSchema.index({ inviteTokenHash: 1 }, { name: 'idx_invite_token_hash' });
const Invite = mongoose.model('Invite', inviteSchema);

module.exports = {
  INVITE_TTL_MS,
  Invite
};
