'use strict';

const mongoose = require('mongoose');

// Gruba katılma isteği modeli — 30 gün sonra TTL ile silinir
const JOIN_REQUEST_TTL_MS = 30 * 24 * 60 * 60 * 1000;
// Girişli hesabın isteğinde accountId dolu (ad/şifre hesaptan); eski girişsiz formda boştur ve
// istek kabul edilince userName/password ile hesap açılır (hesap _id'si = istek _id'si).
const joinRequestSchema = new mongoose.Schema({
  groupId: String,
  accountId: { type: String, default: null },
  userName: String,
  name: String,
  // Yalnız hesap sisteminden önceki girişsiz isteklerde: bcrypt özeti.
  password: String,
  profileImage: String,
  status: { type: String, default: 'pending' }, // pending, accepted, rejected
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, default: () => new Date(Date.now() + JOIN_REQUEST_TTL_MS) }
});
joinRequestSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const JoinRequest = mongoose.model('JoinRequest', joinRequestSchema, 'jointogroups');



module.exports = {
  JoinRequest
};
