'use strict';

/*
 * Günlük çetele: her grubun tek takip biçimi.
 * - Alanlar UserGroup.ceteleFields içinde gruba özeldir. En az bir alan vardır;
 *   ilk açık alan "okuma alanı"dır (varsayılan "Kitap okuma"): lig, seri ve sıralama
 *   bu alana göre hesaplanır.
 * - Her sayı alışkanlığının aynı biçimde olumlu (positiveOptions: yapıldı) ve olumsuz
 *   (negativeOptions: yapılmadı) seçenekleri vardır; her seçenek sayı (miktar) ya da kısa yazıdır
 *   ("Okudum", "Kılmadım"…). allowCustom açıksa seçenekler dışında da (olumlu) bir sayı girilebilir.
 * - Kayıt değeri: sayı > 0 → olumlu + miktar; { done, choice } → yazı seçeneği; { done: false, amount }
 *   → olumsuz sayı seçeneği. Eski kayıtlarda 0 = olumsuz (eski "Yapmadım"/zeroLabel).
 * - Okuma alanının değeri readingstatuses_<groupId> içinde tutulur (olumlu → okudum, olumsuz →
 *   okumadım; sayı amount'ta, yazı seçeneği choice'ta). Eski okuma kayıtları da buradadır.
 * - Diğer alanların değerleri cetele_<groupId> koleksiyonunda kişi + gün başına tek belgedir.
 */

const MAX_ACTIVE_FIELDS = 12;
const MAX_OPTIONS = 12;
const MAX_LABEL_LENGTH = 30;
const MAX_TEXT_LENGTH = 280;
const MAX_RANGE_DAYS = 400;
const DEFAULT_RANGE_DAYS = 35;
const MAX_NUMBER = 99999;
const VALID_UNITS = new Set(['sayfa', 'dakika', 'vakit', 'saat', 'adet', 'bab', '']);
const READ_FIELD_UNITS = new Set(['sayfa', 'dakika']);
const VALID_STEPS = new Set([1, 0.5, 0.25]);
const FIELD_KEY_PATTERN = /^[a-z][a-z0-9-]{1,23}$/;
const DEFAULT_READ_FIELD_KEY = 'kitap';
const MAX_CHOICE_LENGTH = 20;

function defaultReadField(unit = 'sayfa', key = DEFAULT_READ_FIELD_KEY) {
  return {
    key,
    label: 'Kitap okuma',
    type: 'sayi',
    unit: READ_FIELD_UNITS.has(unit) ? unit : 'sayfa',
    positiveOptions: [5, 10, 20, 30, 50, 'Okudum'],
    negativeOptions: ['Okumadım'],
    options: [5, 10, 20, 30, 50],
    step: 1,
    max: 9999,
    allowCustom: true,
    required: false,
    archived: false
  };
}

function cleanText(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
}

const numbersOf = list => list.filter(item => typeof item === 'number');
const textsOf = list => list.filter(item => typeof item === 'string');

// Olumlu/olumsuz listeleri olmayan eski alan tanımı: options (sayılar) + zeroLabel ("Yapmadım").
// Okuma alanında eskiden "Okumadım" hep vardı; yeni biçimde "Okudum" da varsayılan seçenektir.
function legacyChoiceLists(field, isRead) {
  const numbers = Array.isArray(field.options) ? field.options.map(Number).filter(Number.isFinite) : [];
  const positive = [...new Set(numbers.filter(number => number > 0))].sort((a, b) => a - b);
  const negative = [];
  const zeroLabel = cleanText(field.zeroLabel).slice(0, MAX_CHOICE_LENGTH);
  if (zeroLabel) negative.push(zeroLabel);
  else if (isRead) negative.push('Okumadım');
  else if (numbers.includes(0)) negative.push(0);
  if (isRead) positive.push('Okudum');
  return { positive, negative };
}

function cloneField(field, isRead = false) {
  const isNumber = field.type === 'sayi';
  const hasLists = Array.isArray(field.positiveOptions) || Array.isArray(field.negativeOptions);
  const legacy = isNumber && !hasLists ? legacyChoiceLists(field, isRead) : null;
  let positive = [];
  let negative = [];
  if (legacy) ({ positive, negative } = legacy);
  else if (isNumber) {
    positive = [...(field.positiveOptions || [])];
    negative = [...(field.negativeOptions || [])];
  }
  return {
    key: field.key,
    label: field.label,
    type: field.type,
    unit: field.unit || '',
    positiveOptions: positive,
    negativeOptions: negative,
    options: numbersOf(positive),
    step: field.step,
    max: field.max,
    allowCustom: field.allowCustom !== false,
    required: field.required === true,
    archived: field.archived === true
  };
}

function defaultCeteleFields(unit = 'sayfa') {
  return [defaultReadField(unit)];
}

function isStepMultiple(value, step) {
  const ratio = value / step;
  return Math.abs(ratio - Math.round(ratio)) < 1e-9;
}

function activeFields(fields) {
  return fields.filter(field => !field.archived);
}

function findField(fields, key) {
  return fields.find(field => field.key === key) || null;
}

function isValidReadFieldDefinition(field) {
  return Boolean(field)
    && !field.archived
    && field.type === 'sayi'
    && READ_FIELD_UNITS.has(field.unit)
    && field.step === 1;
}

function uniqueKey(fields, base) {
  const used = new Set(fields.map(field => field.key));
  let key = base;
  let index = 2;
  while (used.has(key)) key = `${base}-${index++}`;
  return key;
}

// Gruptan istemciye gidecek, her zaman geçerli yapılandırma.
// Alan kaydı yoksa ya da ilk açık alan okuma alanı olamıyorsa başa "Kitap okuma" eklenir.
function getCeteleConfig(group) {
  const unit = group?.amountType === 'dakika' ? 'dakika' : 'sayfa';
  const raw = Array.isArray(group?.ceteleFields) ? group.ceteleFields : [];
  const firstActive = raw.find(field => field && field.archived !== true);
  const readRaw = isValidReadFieldDefinition(firstActive) ? firstActive : null;
  const fields = raw.map(field => cloneField(field, field === readRaw));
  if (!readRaw) {
    fields.unshift(defaultReadField(unit, uniqueKey(fields, DEFAULT_READ_FIELD_KEY)));
  }
  return {
    fields,
    readField: activeFields(fields)[0].key
  };
}

// Bir seçenek listesini doğrular: sayılar (küçükten büyüğe) önce, yazılar verildiği sırayla.
function parseChoiceList(list, { label, kind, positive, max, step }) {
  if (list.length > MAX_OPTIONS) return { error: `"${label}" alışkanlığında en çok ${MAX_OPTIONS} ${kind} seçenek olabilir` };
  const numbers = [];
  const texts = [];
  for (const item of list) {
    if (typeof item === 'number') {
      if (!Number.isFinite(item) || item < 0 || (positive && item === 0) || item > max || !isStepMultiple(item, step)) {
        return { error: `"${label}" alışkanlığının ${kind} seçenekleri geçersiz` };
      }
      if (!numbers.includes(item)) numbers.push(item);
    } else if (typeof item === 'string') {
      const text = cleanText(item);
      if (!text || text.length > MAX_CHOICE_LENGTH) {
        return { error: `"${label}" alışkanlığındaki seçenekler 1-${MAX_CHOICE_LENGTH} karakter olmalıdır` };
      }
      if (!texts.includes(text)) texts.push(text);
    } else {
      return { error: `"${label}" alışkanlığının ${kind} seçenekleri geçersiz` };
    }
  }
  return { choices: [...numbers.sort((a, b) => a - b), ...texts] };
}

function normalizeFieldInput(raw) {
  if (!raw || typeof raw !== 'object') return { error: 'Alışkanlık bilgisi geçersiz' };
  const key = String(raw.key || '').trim();
  if (!FIELD_KEY_PATTERN.test(key)) return { error: 'Alışkanlık anahtarı geçersiz' };
  const label = cleanText(raw.label);
  if (!label || label.length > MAX_LABEL_LENGTH) {
    return { error: `Alışkanlık adı 1-${MAX_LABEL_LENGTH} karakter olmalıdır` };
  }
  const type = raw.type === 'metin' ? 'metin' : raw.type === 'sayi' ? 'sayi' : null;
  if (!type) return { error: `"${label}" alışkanlığının türü geçersiz` };
  const archived = raw.archived === true;
  const required = raw.required === true && !archived;

  if (type === 'metin') {
    return {
      field: { key, label, type, unit: '', positiveOptions: [], negativeOptions: [], options: [], step: 1, max: MAX_TEXT_LENGTH, allowCustom: true, required, archived }
    };
  }

  const unit = typeof raw.unit === 'string' ? raw.unit : '';
  if (!VALID_UNITS.has(unit)) return { error: `"${label}" alışkanlığının birimi geçersiz` };
  const step = Number(raw.step ?? 1);
  if (!VALID_STEPS.has(step)) return { error: `"${label}" alışkanlığının adımı geçersiz` };
  const max = Number(raw.max ?? MAX_NUMBER);
  if (!Number.isFinite(max) || max < step || max > MAX_NUMBER || !isStepMultiple(max, step)) {
    return { error: `"${label}" alışkanlığının üst sınırı geçersiz` };
  }
  // Eski biçim (options + zeroLabel) de kabul edilir.
  const hasLists = Array.isArray(raw.positiveOptions) || Array.isArray(raw.negativeOptions);
  let rawPositive;
  let rawNegative;
  if (hasLists) {
    rawPositive = Array.isArray(raw.positiveOptions) ? raw.positiveOptions : [];
    rawNegative = Array.isArray(raw.negativeOptions) ? raw.negativeOptions : [];
  } else {
    const rawOptions = Array.isArray(raw.options) ? raw.options.map(Number) : [];
    const zeroLabel = cleanText(raw.zeroLabel);
    rawPositive = rawOptions.filter(option => option !== 0);
    if (zeroLabel) rawNegative = [zeroLabel];
    else rawNegative = rawOptions.includes(0) ? [0] : [];
  }
  const context = { label, max, step };
  const positive = parseChoiceList(rawPositive, { ...context, kind: 'olumlu', positive: true });
  if (positive.error) return { error: positive.error };
  const negative = parseChoiceList(rawNegative, { ...context, kind: 'olumsuz', positive: false });
  if (negative.error) return { error: negative.error };
  if (positive.choices.some(choice => negative.choices.includes(choice))) {
    return { error: `"${label}" alışkanlığında bir seçenek hem olumlu hem olumsuz olamaz` };
  }
  const allowCustom = raw.allowCustom !== false;
  if (!allowCustom && positive.choices.length === 0) {
    return { error: `"${label}" alışkanlığında olumlu seçenek ya da serbest giriş olmalıdır` };
  }
  return {
    field: {
      key,
      label,
      type,
      unit,
      positiveOptions: positive.choices,
      negativeOptions: negative.choices,
      options: numbersOf(positive.choices),
      step,
      max,
      allowCustom,
      required,
      archived
    }
  };
}

// Yöneticinin gönderdiği alan listesini doğrular. İlk alan okuma alanıdır ve kapatılamaz.
// Önceki alanlar silinmez; listede yoksa arşivlenmiş olarak korunur (geçmiş kayıtlar anlamını yitirmesin).
function validateCeteleFields(input, previousFields = []) {
  if (!Array.isArray(input) || input.length === 0) return { error: 'En az bir alışkanlık gerekli' };
  const fields = [];
  const keys = new Set();
  for (const raw of input) {
    const { field, error } = normalizeFieldInput(raw);
    if (error) return { error };
    if (keys.has(field.key)) return { error: 'Aynı anahtara sahip iki alışkanlık olamaz' };
    const previous = findField(previousFields, field.key);
    if (previous && previous.type !== field.type) {
      return { error: `"${field.label}" alışkanlığının türü sonradan değiştirilemez` };
    }
    keys.add(field.key);
    fields.push(field);
  }
  if (!isValidReadFieldDefinition(fields[0])) {
    return { error: 'İlk alışkanlık lig hesabında kullanılır: açık, sayfa ya da dakika birimli ve tam sayılı olmalıdır' };
  }
  previousFields.forEach(previous => {
    if (!keys.has(previous.key)) fields.push({ ...cloneField(previous), required: false, archived: true });
  });
  if (activeFields(fields).length > MAX_ACTIVE_FIELDS) {
    return { error: `En çok ${MAX_ACTIVE_FIELDS} açık alışkanlık olabilir` };
  }
  return { fields };
}

function toNumber(raw) {
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string' && raw.trim() !== '') return Number(raw.replace(',', '.'));
  return NaN;
}

// Sayı alışkanlığının tek değerini doğrular. Sayı → olumlu miktar; { done, choice } → yazı seçeneği;
// { done: false, amount } → olumsuz sayı seçeneği. 0 (eski "Yapmadım") olumsuz seçenek varsa kabul edilir.
function sanitizeNumberValue(field, raw) {
  const invalid = { error: `${field.label} için geçersiz değer` };
  const positive = field.positiveOptions || [];
  const negative = field.negativeOptions || [];
  const positiveAmount = number => {
    if (!Number.isFinite(number) || number < 0 || number > field.max || !isStepMultiple(number, field.step)) return invalid;
    if (number === 0) return negative.length ? { value: 0 } : invalid;
    if (!field.allowCustom && !positive.includes(number)) {
      return { error: `${field.label} için seçeneklerden biri seçilmelidir` };
    }
    return { value: number };
  };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return positiveAmount(toNumber(raw));
  if (typeof raw.done !== 'boolean') return invalid;
  if (typeof raw.choice === 'string') {
    const choice = cleanText(raw.choice);
    if (!textsOf(raw.done ? positive : negative).includes(choice)) return invalid;
    return { value: { done: raw.done, choice } };
  }
  const amount = toNumber(raw.amount);
  if (raw.done) return positiveAmount(amount);
  if (!numbersOf(negative).includes(amount)) return invalid;
  return { value: { done: false, amount } };
}

// Kayıt değerlerini alan tanımlarına göre temizler. Boş bırakılan alan kaydedilmez.
function sanitizeEntryValues(fields, values) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) {
    return { error: 'Çetele değerleri geçersiz' };
  }
  const result = {};
  for (const field of activeFields(fields)) {
    if (!Object.hasOwn(values, field.key)) continue;
    const raw = values[field.key];
    if (raw === null || raw === undefined || raw === '') continue;
    if (field.type === 'metin') {
      if (typeof raw !== 'string') return { error: `${field.label} metin olmalıdır` };
      const text = raw.trim();
      if (text.length > MAX_TEXT_LENGTH) return { error: `${field.label} en çok ${MAX_TEXT_LENGTH} karakter olabilir` };
      if (text) result[field.key] = text;
      continue;
    }
    const { value, error } = sanitizeNumberValue(field, raw);
    if (error) return { error };
    result[field.key] = value;
  }
  return { values: result };
}

// Okuma alanının değerinden okuma satırını üretir. null: o gün için satır olmamalı.
// { status, amount } ve yazı seçeneği seçildiyse choice.
function readingStatusForEntry(readField, values) {
  if (!readField || !values || !Object.hasOwn(values, readField)) return null;
  const raw = values[readField];
  if (raw && typeof raw === 'object') {
    const amount = !raw.done && Number.isFinite(raw.amount) ? Math.min(MAX_NUMBER, Math.round(raw.amount)) : null;
    const reading = { status: raw.done ? 'okudum' : 'okumadım', amount };
    if (typeof raw.choice === 'string' && raw.choice) reading.choice = raw.choice;
    return reading;
  }
  const value = Number(raw);
  if (raw === null || raw === '' || !Number.isFinite(value)) return null;
  if (value > 0) return { status: 'okudum', amount: Math.min(MAX_NUMBER, Math.round(value)) };
  return { status: 'okumadım', amount: null };
}

// Gün için en az bir değer varsa zorunlu alanların hepsi dolu olmalıdır.
// Boş gün (hiç değer yok) kayıt sayılmaz; temizlemek serbesttir.
// Olumsuz seçenek ("Okumadım", "Kılmadım") de dolu sayılır.
function missingRequiredFields(fields, hasValue) {
  const present = activeFields(fields).map(field => ({ field, filled: hasValue(field) }));
  if (!present.some(item => item.filled)) return [];
  return present.filter(item => item.field.required && !item.filled).map(item => item.field.label);
}

function parseRange(query, { isValidDate, todayKey, shiftDateKey }) {
  const to = query?.to ? String(query.to) : todayKey;
  const from = query?.from ? String(query.from) : shiftDateKey(to, -(DEFAULT_RANGE_DAYS - 1));
  if (!isValidDate(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) return { error: 'Geçersiz tarih aralığı' };
  if (shiftDateKey(from, MAX_RANGE_DAYS) <= to) return { error: `Tarih aralığı en çok ${MAX_RANGE_DAYS} gün olabilir` };
  return { from, to };
}

function withoutKey(values, key) {
  const copy = { ...(values || {}) };
  delete copy[key];
  return copy;
}

function createCeteleService(dependencies) {
  const {
    UserGroup,
    activeUserQuery,
    getGroupCollections
  } = dependencies;

  function configFor(group) {
    return getCeteleConfig(group);
  }

  async function findActiveUser(groupId, userId) {
    const { users } = getGroupCollections(groupId);
    return users.findOne({ _id: userId, ...activeUserQuery() }).select('_id').lean();
  }

  async function syncReadingStatus(groupId, readField, userId, date, values) {
    const { readingStatuses } = getGroupCollections(groupId);
    const reading = readingStatusForEntry(readField, values);
    if (!reading) {
      await readingStatuses.deleteOne({ userId, date });
      return null;
    }
    const $set = { userId, date, status: reading.status, updatedAt: new Date() };
    const $unset = {};
    if (reading.amount === null) $unset.amount = 1;
    else $set.amount = reading.amount;
    if (reading.choice) $set.choice = reading.choice;
    else $unset.choice = 1;
    await readingStatuses.updateOne({ userId, date }, { $set, $unset }, { upsert: true });
    return reading;
  }

  // Yalnız gövdede yer alan alanlar güncellenir; null/boş gönderilen alan silinir,
  // gönderilmeyen alana dokunulmaz. Okuma alanı okuma satırına, diğerleri çetele belgesine yazılır.
  async function saveEntry({ group, userId, date, values }) {
    const config = configFor(group);
    const { values: cleanValues, error } = sanitizeEntryValues(config.fields, values);
    if (error) return { status: 400, error };
    if (!await findActiveUser(group.groupId, userId)) return { status: 404, error: 'Kullanıcı bulunamadı' };

    const { ceteleEntries, readingStatuses } = getGroupCollections(group.groupId);
    if (activeFields(config.fields).some(field => field.required)) {
      const existingEntry = await ceteleEntries.findOne({ userId, date }).select('values').lean();
      const existingReading = Object.hasOwn(values, config.readField)
        ? null
        : await readingStatuses.findOne({ userId, date }).select('status').lean();
      const missing = missingRequiredFields(config.fields, field => {
        if (Object.hasOwn(values, field.key)) return Object.hasOwn(cleanValues, field.key);
        if (field.key === config.readField) return Boolean(existingReading);
        return existingEntry?.values?.[field.key] !== undefined;
      });
      if (missing.length) {
        return {
          status: 400,
          code: 'REQUIRED_FIELDS_MISSING',
          error: `Zorunlu alışkanlıklar boş bırakılamaz: ${missing.join(', ')}`
        };
      }
    }
    const providedExtras = activeFields(config.fields)
      .filter(field => field.key !== config.readField && Object.hasOwn(values, field.key));
    let entry = await ceteleEntries.findOne({ userId, date }).select('values').lean();
    if (providedExtras.length) {
      const merged = withoutKey(entry?.values, config.readField);
      providedExtras.forEach(field => {
        if (Object.hasOwn(cleanValues, field.key)) merged[field.key] = cleanValues[field.key];
        else delete merged[field.key];
      });
      if (Object.keys(merged).length === 0) {
        await ceteleEntries.deleteOne({ userId, date });
        entry = null;
      } else {
        entry = await ceteleEntries.findOneAndUpdate(
          { userId, date },
          { $set: { userId, date, values: merged, updatedAt: new Date() } },
          { upsert: true, returnDocument: 'after', lean: true }
        );
      }
    }
    const touchesReading = Object.hasOwn(values, config.readField);
    const reading = touchesReading
      ? await syncReadingStatus(group.groupId, config.readField, userId, date, cleanValues)
      : undefined;
    const extraValues = withoutKey(entry?.values, config.readField);
    return {
      status: 200,
      entry: Object.keys(extraValues).length ? { userId, date, values: extraValues } : null,
      readingChanged: touchesReading,
      reading: reading || null
    };
  }

  async function deleteEntry({ group, userId, date }) {
    const config = configFor(group);
    const { ceteleEntries } = getGroupCollections(group.groupId);
    await ceteleEntries.deleteOne({ userId, date });
    await syncReadingStatus(group.groupId, config.readField, userId, date, {});
    return { status: 200 };
  }

  // Okuma alanı dışındaki değerler; gruptaki her üye hepsini görür. Okuma değerleri /api/all-data'dan gelir.
  async function listEntries({ group, from, to }) {
    const config = configFor(group);
    const { ceteleEntries } = getGroupCollections(group.groupId);
    const entries = await ceteleEntries.find({ date: { $gte: from, $lte: to } })
      .select('userId date values')
      .sort({ date: 1 })
      .lean();
    return {
      config,
      from,
      to,
      entries: entries
        .map(entry => ({ ...entry, values: withoutKey(entry.values, config.readField) }))
        .filter(entry => Object.keys(entry.values).length > 0)
        .map(entry => ({ userId: String(entry.userId), date: entry.date, values: entry.values }))
    };
  }

  // Alışkanlık çizelgesinin tüm zaman başarı oranı için: `before` gününden önceki kayıtlarda her üye ve
  // okuma dışı alan için ilk kayıt günü ile "yapıldı" gün sayısı. İstemci `before` ve sonrasını kendi
  // deposundan ekler (anlık düzenlemeler de böylece sayılır). "Yapıldı" kuralı istemcideki
  // RoTaKipCetele.habitOf ile aynıdır: sayı > 0, boş olmayan metin, true ya da { done: true }.
  async function summarizeEntries({ group, before }) {
    const config = configFor(group);
    const { ceteleEntries } = getGroupCollections(group.groupId);
    const value = '$kv.v';
    const doneExpression = {
      $switch: {
        branches: [
          { case: { $in: [{ $type: value }, ['double', 'int', 'long', 'decimal']] }, then: { $gt: [value, 0] } },
          { case: { $eq: [{ $type: value }, 'string'] }, then: { $gt: [{ $strLenCP: value }, 0] } },
          { case: { $eq: [{ $type: value }, 'bool'] }, then: value },
          { case: { $eq: [{ $type: value }, 'object'] }, then: { $eq: [`${value}.done`, true] } }
        ],
        default: false
      }
    };
    // Sıralamadaki "toplam miktar": yalnız yapılan günlerin sayı miktarı (yazı seçeneğinde 0).
    const amountExpression = {
      $switch: {
        branches: [
          { case: { $in: [{ $type: value }, ['double', 'int', 'long', 'decimal']] }, then: value },
          { case: { $eq: [{ $type: value }, 'object'] }, then: { $ifNull: [`${value}.amount`, 0] } }
        ],
        default: 0
      }
    };
    const rows = await ceteleEntries.aggregate([
      { $match: { date: { $lt: before } } },
      { $project: { userId: 1, date: 1, kv: { $objectToArray: { $ifNull: ['$values', {}] } } } },
      { $unwind: '$kv' },
      { $match: { 'kv.k': { $ne: config.readField }, 'kv.v': { $ne: null } } },
      {
        $group: {
          _id: { userId: '$userId', key: '$kv.k' },
          first: { $min: '$date' },
          done: { $sum: { $cond: [doneExpression, 1, 0] } },
          amount: { $sum: { $cond: [doneExpression, amountExpression, 0] } }
        }
      }
    ]);
    return {
      before,
      stats: rows.map(row => ({
        userId: String(row._id.userId),
        key: row._id.key,
        first: row.first,
        done: row.done,
        amount: Number(row.amount) || 0
      }))
    };
  }

  // Alanlar. Grubun okuma birimi (amountType) ilk alanın birimine eşitlenir.
  async function updateConfig({ group, body }) {
    const config = configFor(group);
    const update = {};
    let fields = config.fields;
    if (body.fields !== undefined) {
      const result = validateCeteleFields(body.fields, config.fields);
      if (result.error) return { status: 400, error: result.error };
      fields = result.fields;
      update.ceteleFields = fields;
      update.amountType = activeFields(fields)[0].unit;
    }
    if (Object.keys(update).length === 0) return { status: 400, error: 'Değişiklik yok' };

    const updatedGroup = await UserGroup.findOneAndUpdate(
      { groupId: group.groupId },
      { $set: update },
      { returnDocument: 'after' }
    ).lean();
    if (!updatedGroup) return { status: 404, error: 'Grup bulunamadı' };
    return { status: 200, group: updatedGroup, config: configFor(updatedGroup) };
  }

  return {
    ceteleService: {
      configFor,
      deleteEntry,
      listEntries,
      saveEntry,
      summarizeEntries,
      updateConfig
    }
  };
}

module.exports = {
  DEFAULT_READ_FIELD_KEY,
  MAX_ACTIVE_FIELDS,
  MAX_RANGE_DAYS,
  createCeteleService,
  defaultCeteleFields,
  defaultReadField,
  getCeteleConfig,
  isValidReadFieldDefinition,
  missingRequiredFields,
  parseRange,
  readingStatusForEntry,
  sanitizeEntryValues,
  validateCeteleFields
};
