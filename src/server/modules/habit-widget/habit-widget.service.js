'use strict';

const crypto = require('node:crypto');

const { HabitWidgetToken } = require('./habit-widget.models');

// Android "Alışkanlıklarım" aracı (mobile/…/HabitWidget*.java): grubun açık alışkanlıkları, seçenekleri ve
// kişinin bugünkü değerleri tek cevapta gelir; araç seçimi yine çetele kaydıyla (ceteleService.saveEntry,
// kısmi) yazar. Böylece okuma alanı okuma satırına, diğerleri cetele_<groupId>'ye gider; seri, lig ve
// sıralama sitedeki gibi güncellenir. Değer biçimi sitedekiyle aynıdır (cetele-store.js habitOf):
// sayı > 0 → olumlu miktar; { done, choice } → yazı seçeneği; { done: false, amount } → olumsuz sayı.

// Aynı hesap + grup için en çok bu kadar anahtar (her cihazda bir); fazlası en eskisinden silinir.
const MAX_TOKENS_PER_GROUP = 5;
// lastUsedAt her istekte değil, en çok bu aralıkla yazılır (TTL yalnız boşta kalmayı ölçer).
const TOUCH_INTERVAL_MS = 6 * 60 * 60 * 1000;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const numberFormat = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 });

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function formatNumber(value) {
  return numberFormat.format(value);
}

// Sitedeki Ben formunun hapları (okumalar-today.js choiceChips): önce olumlu, sonra olumsuz seçenekler.
function choiceChips(field) {
  const chip = (option, done) => (typeof option === 'number'
    ? { label: formatNumber(option), done, value: done ? option : { done: false, amount: option } }
    : { label: String(option), done, value: { done, choice: String(option) } });
  return [
    ...(field.positiveOptions || []).map(option => chip(option, true)),
    ...(field.negativeOptions || []).map(option => chip(option, false))
  ];
}

// Okuma satırından okuma alanının değeri (cetele-store.js readValueOf ile aynı kural).
function readValueOf(reading) {
  if (!reading || !reading.status) return null;
  const amount = reading.amount === null || reading.amount === undefined ? null : Number(reading.amount);
  const hasAmount = amount !== null && Number.isFinite(amount);
  if (reading.status === 'okudum' && hasAmount) return amount;
  const value = { done: reading.status === 'okudum' };
  if (!value.done && hasAmount) value.amount = amount;
  if (typeof reading.choice === 'string' && reading.choice) value.choice = reading.choice;
  return value;
}

function createHabitWidgetService(dependencies) {
  const {
    UserGroup,
    accountService,
    ceteleService,
    getGroupCollections,
    isReadingDateAllowedByPolicy,
    isSafeGroupId,
    istanbulDateKey,
    istanbulYesterdayKey,
    membershipService
  } = dependencies;

  // Hesabın aracı kurabileceği gruplar (araç ayar ekranındaki liste): aktif üyelikler, ada göre.
  async function listGroups(account) {
    const groupIds = (account.groups || []).map(group => group.groupId).filter(isSafeGroupId);
    if (!groupIds.length) return [];
    const groups = await UserGroup.find({ groupId: { $in: groupIds } }).select('groupId groupName').lean();
    const rows = await Promise.all(groups.map(async group => {
      const member = await membershipService.getActiveMembership(group.groupId, account._id);
      return member ? { groupId: group.groupId, name: group.groupName || group.groupId } : null;
    }));
    return rows.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  }

  async function issueToken({ accountId, groupId }) {
    if (!isSafeGroupId(groupId)) return { status: 400, error: 'Geçersiz grup' };
    const group = await UserGroup.findOne({ groupId }).select('groupId groupName').lean();
    if (!group) return { status: 404, error: 'Grup bulunamadı' };
    if (!await membershipService.getActiveMembership(groupId, accountId)) {
      return { status: 403, code: 'NOT_MEMBER', error: 'Bu grubun üyesi değilsiniz' };
    }
    const token = crypto.randomBytes(32).toString('base64url');
    await HabitWidgetToken.create({ tokenHash: hashToken(token), accountId: String(accountId), groupId });
    const extra = await HabitWidgetToken.find({ accountId: String(accountId), groupId })
      .sort({ lastUsedAt: -1 })
      .skip(MAX_TOKENS_PER_GROUP)
      .select('_id')
      .lean();
    if (extra.length) await HabitWidgetToken.deleteMany({ _id: { $in: extra.map(row => row._id) } });
    return { status: 200, token, group: { groupId, name: group.groupName || groupId } };
  }

  // Anahtarın sahibi hâlâ grubun aktif üyesi mi? Değilse (gruptan çıktı, hesap silindi, grup silindi)
  // anahtar da silinir; araç "giriş yapın / üye değilsiniz" der.
  async function authenticate(rawToken) {
    if (typeof rawToken !== 'string' || !TOKEN_PATTERN.test(rawToken)) return { code: 'WIDGET_TOKEN_INVALID' };
    const token = await HabitWidgetToken.findOne({ tokenHash: hashToken(rawToken) }).lean();
    if (!token) return { code: 'WIDGET_TOKEN_INVALID' };
    const [account, group] = await Promise.all([
      accountService.findAccountById(token.accountId),
      UserGroup.findOne({ groupId: token.groupId }).lean()
    ]);
    const member = account && group
      ? await membershipService.getActiveMembership(token.groupId, token.accountId)
      : null;
    if (!member) {
      await HabitWidgetToken.deleteOne({ _id: token._id });
      return { code: account ? 'NOT_MEMBER' : 'WIDGET_TOKEN_INVALID' };
    }
    if (Date.now() - new Date(token.lastUsedAt).getTime() > TOUCH_INTERVAL_MS) {
      await HabitWidgetToken.updateOne({ _id: token._id }, { $set: { lastUsedAt: new Date() } });
    }
    return { accountId: String(token.accountId), authority: member.authority, group };
  }

  async function revokeToken(rawToken) {
    if (typeof rawToken !== 'string' || !TOKEN_PATTERN.test(rawToken)) return;
    await HabitWidgetToken.deleteOne({ tokenHash: hashToken(rawToken) });
  }

  // Aracın çizeceği her şey: grup adı, gün, açık alışkanlıklar (seçenekleriyle) ve kişinin o günkü değerleri.
  async function getState({ group, accountId, date = istanbulDateKey() }) {
    const config = ceteleService.configFor(group);
    const { ceteleEntries, readingStatuses } = getGroupCollections(group.groupId);
    const [entry, reading] = await Promise.all([
      ceteleEntries.findOne({ userId: accountId, date }).select('values').lean(),
      readingStatuses.findOne({ userId: accountId, date }).select('status amount choice').lean()
    ]);
    const values = { ...(entry?.values || {}) };
    delete values[config.readField];
    const readValue = readValueOf(reading);
    if (readValue !== null) values[config.readField] = readValue;
    const fields = config.fields
      .filter(field => !field.archived)
      .map(field => ({
        key: field.key,
        label: field.label,
        type: field.type,
        unit: field.unit || '',
        required: field.required === true,
        allowCustom: field.allowCustom !== false,
        step: field.step,
        max: field.max,
        isRead: field.key === config.readField,
        chips: field.type === 'metin' ? [] : choiceChips(field),
        value: Object.hasOwn(values, field.key) ? values[field.key] : null
      }));
    return {
      group: { groupId: group.groupId, name: group.groupName || group.groupId },
      date,
      fields
    };
  }

  // Araçtan gelen (kısmi) kayıt. Gün grubun düzenleme ayarına uymalıdır (araç bugünü, çevrimdışı kalıp
  // gece yarısından sonra gönderilen kayıtta dünü yazar).
  async function saveEntry({ group, accountId, authority, date, values }) {
    const today = istanbulDateKey();
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return { status: 400, error: 'Geçersiz tarih' };
    }
    if (date > today || (authority !== 'admin'
      && !isReadingDateAllowedByPolicy(date, group.readingEditPolicy, today, istanbulYesterdayKey()))) {
      return { status: 403, code: 'READING_EDIT_DATE_RESTRICTED', error: 'Bu gün artık değiştirilemez' };
    }
    if (!values || typeof values !== 'object' || Array.isArray(values) || !Object.keys(values).length) {
      return { status: 400, error: 'Değişiklik yok' };
    }
    const result = await ceteleService.saveEntry({ group, userId: accountId, date, values });
    if (result.error) return result;
    return { status: 200, state: await getState({ group, accountId }) };
  }

  return {
    habitWidgetService: {
      authenticate,
      getState,
      issueToken,
      listGroups,
      revokeToken,
      saveEntry
    }
  };
}

module.exports = {
  MAX_TOKENS_PER_GROUP,
  choiceChips,
  createHabitWidgetService,
  hashToken,
  readValueOf
};
