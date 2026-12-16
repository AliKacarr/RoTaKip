'use strict';

const mongoose = require('mongoose');

// Android "Alışkanlıklarım" ana ekran aracının anahtarı. Araç WebView dışında çalıştığı için oturum çerezi
// taşımaz; kurulurken uygulamanın oturumuyla bir kez alınan bu anahtarla yalnız o hesabın o gruptaki
// bugünkü çetelesini okur ve yazar. Ham anahtar yalnız cihazda durur, burada SHA-256 özeti saklanır.
// Araç 120 gün hiç kullanılmazsa (lastUsedAt) anahtar TTL ile silinir; kullanıldıkça süre uzar.
const HABIT_WIDGET_TOKEN_IDLE_SECONDS = 120 * 24 * 60 * 60;

const habitWidgetTokenSchema = new mongoose.Schema({
  tokenHash: { type: String, required: true },
  accountId: { type: String, required: true },
  groupId: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
  lastUsedAt: { type: Date, default: Date.now }
});
habitWidgetTokenSchema.index({ tokenHash: 1 }, { unique: true, name: 'uniq_token_hash' });
habitWidgetTokenSchema.index({ accountId: 1, groupId: 1, lastUsedAt: -1 }, { name: 'idx_account_group' });
habitWidgetTokenSchema.index(
  { lastUsedAt: 1 },
  { expireAfterSeconds: HABIT_WIDGET_TOKEN_IDLE_SECONDS, name: 'ttl_last_used_at' }
);

const HabitWidgetToken = mongoose.models.HabitWidgetToken
  || mongoose.model('HabitWidgetToken', habitWidgetTokenSchema, 'habit_widget_tokens');

module.exports = {
  HABIT_WIDGET_TOKEN_IDLE_SECONDS,
  HabitWidgetToken
};
