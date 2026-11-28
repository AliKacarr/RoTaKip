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
// Kaynaklar ve başlıklar OneSignal bildirimleriyle (getRandomVecizeForPush, onesignal.service.js) aynıdır.
const DAILY_NOTIFICATION_SOURCES = Object.freeze([
  { model: Vecize, type: 'vecize', heading: 'Bir Söz' },
  { model: Ayet, type: 'ayet', heading: 'Bir Ayet' },
  { model: Hadis, type: 'hadis', heading: 'Bir Hadis' },
  { model: Dua, type: 'dua', heading: 'Bir Dua' },
  { model: Hatirlatma, type: 'hatırlatma', heading: 'Bir Hatırlatma' }
]);
const DAILY_NOTIFICATION_MAX_COUNT = 200;

function normalizeDailyNotificationCount(value) {
  const count = Number.parseInt(value, 10);
  if (!Number.isInteger(count) || count < 1) return 1;
  return Math.min(count, DAILY_NOTIFICATION_MAX_COUNT);
}

function shuffleInPlace(items) {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [items[index], items[swapIndex]] = [items[swapIndex], items[index]];
  }
  return items;
}

async function getDailyNotificationBatch(requestedCount) {
  const count = normalizeDailyNotificationCount(requestedCount);
  const counts = await Promise.all(DAILY_NOTIFICATION_SOURCES.map(source => source.model.estimatedDocumentCount()));
  const available = DAILY_NOTIFICATION_SOURCES.filter((_source, index) => counts[index] > 0);
  if (!available.length) return [];

  // Her bildirim için kaynak eşit ihtimalle seçilir (OneSignal'deki gibi), sonra her kaynaktan o kadar belge çekilir.
  const picksBySource = new Map();
  for (let index = 0; index < count; index += 1) {
    const source = available[Math.floor(Math.random() * available.length)];
    picksBySource.set(source, (picksBySource.get(source) || 0) + 1);
  }

  const groups = await Promise.all(Array.from(picksBySource, async ([source, size]) => {
    const docs = await source.model.aggregate([
      { $match: { sentence: { $type: 'string', $regex: /\S/ } } },
      { $sample: { size } },
      { $project: { _id: 0, sentence: 1 } }
    ]);
    return docs.map(doc => ({
      source: source.type,
      heading: source.heading,
      message: doc.sentence.trim()
    }));
  }));

  return shuffleInPlace(groups.flat());
}

module.exports = {
  getDailyNotificationBatch,
  getRandomVecizeForPush
};
