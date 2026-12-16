'use strict';

const {
  Ayet,
  Dua,
  Hadis,
  Hatirlatma,
  Vecize
} = require('./inspiration.models');

// Günün vecizesi bildirim cron'u (09:00 ve 21:00) - Europe/Istanbul TZ ile
async function getRandomVecizeForPush() {
  try {
    // Tüm koleksiyonlar: vecizeler, ayetler, hadisler, dualar, hatırlatmalar
    const sources = [
      { model: Vecize, name: 'vecizeler', type: 'vecize' },
      { model: Ayet, name: 'ayetler', type: 'ayet' },
      { model: Hadis, name: 'hadisler', type: 'hadis' },
      { model: Dua, name: 'dualar', type: 'dua' },
      { model: Hatirlatma, name: 'hatırlatmalar', type: 'hatırlatma' }
    ];

    // Her koleksiyonun belge sayısını al
    const counts = await Promise.all(sources.map(s => s.model.countDocuments()));

    // Boş olmayan koleksiyonları filtrele
    const availableSources = sources.filter((source, index) => counts[index] > 0);
    if (availableSources.length === 0) return { message: 'Bugün için vecize bulunamadı.', source: 'vecize' };

    // Eşit ihtimalle koleksiyon seç
    const randomSourceIndex = Math.floor(Math.random() * availableSources.length);
    const selectedSource = availableSources[randomSourceIndex];

    // Seçilen koleksiyondan rastgele belge al
    const randomIndex = Math.floor(Math.random() * counts[sources.indexOf(selectedSource)]);
    const doc = await selectedSource.model.findOne().skip(randomIndex).lean();

    return {
      message: doc?.sentence || 'Bugün için vecize bulunamadı.',
      source: selectedSource.type
    };
  } catch (e) {
    console.error('Vecize seçme hatası:', e);
    return { message: 'Bugün için vecize bulunamadı.', source: 'vecize' };
  }
}

// Android uygulamasının yerel (cihazda zamanlanan) sabah/akşam bildirimleri için toplu içerik.
// Uygulama bunları önceden indirip günlere dağıtır; böylece bildirim anında internet gerekmez.
// Başlıklar OneSignal bildirimleriyle (onesignal.service.js) aynıdır. `key`, uygulamanın tür seçimindeki
// adıdır (Tesbihat › Bildirim ayarları, native-notifications.js `types`).
const DAILY_NOTIFICATION_SOURCES = Object.freeze([
  { key: 'ayet', model: Ayet, type: 'ayet', heading: 'Bir Ayet' },
  { key: 'hadis', model: Hadis, type: 'hadis', heading: 'Bir Hadis' },
  { key: 'dua', model: Dua, type: 'dua', heading: 'Bir Dua' },
  // `soz` anahtarı eski sürümlerle uyum için kalır; içerik Risale-i Nur vecizeleridir (`vecizeler`).
  { key: 'soz', model: Vecize, type: 'vecize', heading: 'Bir Söz' }
]);
const DAILY_NOTIFICATION_TYPES = Object.freeze(DAILY_NOTIFICATION_SOURCES.map(source => source.key));
const DAILY_NOTIFICATION_MAX_COUNT = 200;

function normalizeDailyNotificationCount(value) {
  const count = Number.parseInt(value, 10);
  if (!Number.isInteger(count) || count < 1) return 1;
  return Math.min(count, DAILY_NOTIFICATION_MAX_COUNT);
}

// `?types=ayet,hadis` → geçerli türler; boş ya da hiçbiri geçerli değilse tüm türler.
function normalizeDailyNotificationTypes(value) {
  const requested = String(value ?? '').split(',').map(type => type.trim()).filter(Boolean);
  const types = DAILY_NOTIFICATION_TYPES.filter(type => requested.includes(type));
  return types.length ? types : DAILY_NOTIFICATION_TYPES.slice();
}

function shuffleInPlace(items, random = Math.random) {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [items[index], items[swapIndex]] = [items[swapIndex], items[index]];
  }
  return items;
}

// Seçilen türlerin bütün metinleri tek bir torba sayılır ve torbadan tekrar etmeden `count` metin çekilir:
// her metnin seçilme şansı eşittir. Her çekilişte bir kaynağın seçilme olasılığı o kaynakta kalan metin
// sayısıyla orantılıdır; dönen dizi her kaynaktan kaç metin alınacağıdır (kalandan fazla olamaz).
function allocateDailyPicks(counts, count, random = Math.random) {
  const remaining = counts.map(value => Math.max(0, Math.floor(Number(value) || 0)));
  const picks = remaining.map(() => 0);
  let left = remaining.reduce((sum, value) => sum + value, 0);
  for (let draw = 0; draw < count && left > 0; draw += 1) {
    let target = Math.floor(random() * left);
    let index = 0;
    while (target >= remaining[index]) {
      target -= remaining[index];
      index += 1;
    }
    remaining[index] -= 1;
    picks[index] += 1;
    left -= 1;
  }
  return picks;
}

async function getDailyNotificationBatch(requestedCount, requestedTypes) {
  const count = normalizeDailyNotificationCount(requestedCount);
  const types = normalizeDailyNotificationTypes(requestedTypes);
  const sources = DAILY_NOTIFICATION_SOURCES.filter(source => types.includes(source.key));
  const filter = { sentence: { $type: 'string', $regex: /\S/ } };
  const counts = await Promise.all(sources.map(source => source.model.countDocuments(filter)));
  const picks = allocateDailyPicks(counts, count);

  // $sample, istenen sayı koleksiyondakinden azsa aynı belgeyi iki kez vermez.
  const groups = await Promise.all(sources.map(async (source, index) => {
    if (!picks[index]) return [];
    const docs = await source.model.aggregate([
      { $match: filter },
      { $sample: { size: picks[index] } },
      { $project: { _id: 1, sentence: 1 } }
    ]);
    // `id`, Tefekkür okuyucusundaki kartın kimliğidir: bildirime dokununca uygulama o kartı açar
    // (native-notifications.js cardUrl → /tefekkur?bolum=…&kart=<id>, tefekkur-tab.js readRoute).
    return docs.map(doc => ({
      id: String(doc._id),
      source: source.type,
      heading: source.heading,
      message: doc.sentence.trim()
    }));
  }));

  return shuffleInPlace(groups.flat());
}

// Android "Tefekkür" ana ekran araçları (Bir Ayet / Bir Hadis / Bir Vecize / Karışık; TefekkurWidgetData.java):
// araç her saat başı sıradaki metni gösterir, metinleri önceden toplu indirir. Araca sığsın diye yalnız
// `maxLength` karakteri aşmayan metinler verilir. Risale-i Nur vecizeleri Tefekkür'deki gibi `vecizeler`dir.
const WIDGET_TEXT_SOURCES = Object.freeze({
  ayet: Ayet,
  hadis: Hadis,
  vecize: Vecize
});
const WIDGET_TEXT_TYPES = Object.freeze(Object.keys(WIDGET_TEXT_SOURCES));
const WIDGET_TEXT_DEFAULT_COUNT = 48;
const WIDGET_TEXT_MAX_COUNT = 100;
const WIDGET_TEXT_DEFAULT_LENGTH = 260;

function isWidgetTextType(value) {
  return typeof value === 'string' && WIDGET_TEXT_TYPES.includes(value);
}

function clampInteger(value, fallback, min, max) {
  const number = Number.parseInt(value, 10);
  if (!Number.isInteger(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

// "Metin… (Mektubat, On Altıncı Mektup)" → { text: 'Metin…', source: 'Mektubat, On Altıncı Mektup' }.
// Kaynak, metnin sonundaki dengeli parantezdir (metnin içindeki "(sav)" gibi parantezlere dokunulmaz). Hadis
// kaynaklarındaki "B2446 Buhârî" gibi numara önekleri atılır. Sonda parantez yoksa kaynak boştur.
function splitTextSource(sentence) {
  const value = String(sentence ?? '').trim().replace(/\)\s*\.$/, ')');
  if (!value.endsWith(')')) return { text: value, source: '' };
  let depth = 0;
  for (let index = value.length - 1; index >= 0; index -= 1) {
    const char = value[index];
    if (char === ')') depth += 1;
    else if (char === '(') {
      depth -= 1;
      if (depth === 0) {
        const text = value.slice(0, index).trim();
        const source = value.slice(index + 1, -1)
          .replace(/(^|;\s*)[A-ZÇĞİÖŞÜ]{1,2}\d+\s+/g, '$1')
          .replace(/\s+/g, ' ')
          .trim();
        return text ? { text, source } : { text: value, source: '' };
      }
    }
  }
  return { text: value, source: '' };
}

async function getWidgetTexts(type, requestedCount, requestedMaxLength) {
  if (!isWidgetTextType(type)) return null;
  const count = clampInteger(requestedCount, WIDGET_TEXT_DEFAULT_COUNT, 1, WIDGET_TEXT_MAX_COUNT);
  const maxLength = clampInteger(requestedMaxLength, WIDGET_TEXT_DEFAULT_LENGTH, 80, 1000);
  // Uzunluk ayrı aşamada süzülür: $strLenCP yalnız metin olan belgelerde çalışır.
  const docs = await WIDGET_TEXT_SOURCES[type].aggregate([
    { $match: { sentence: { $type: 'string', $regex: /\S/ } } },
    { $match: { $expr: { $lte: [{ $strLenCP: '$sentence' }, maxLength] } } },
    { $sample: { size: count } },
    { $project: { _id: 1, sentence: 1 } }
  ]);
  // `id`, Tefekkür okuyucusundaki kartın kimliğidir (tefekkur.service.js normalizeTextDocument): araca dokununca
  // uygulama o kartı açar (/tefekkur?bolum=…&kart=<id>, tefekkur-tab.js readRoute).
  return docs
    .map(doc => ({ id: String(doc._id), ...splitTextSource(doc.sentence) }))
    .filter(item => item.text);
}

module.exports = {
  DAILY_NOTIFICATION_TYPES,
  WIDGET_TEXT_TYPES,
  allocateDailyPicks,
  getWidgetTexts,
  isWidgetTextType,
  splitTextSource,
  getDailyNotificationBatch,
  normalizeDailyNotificationTypes,
  getRandomVecizeForPush
};
