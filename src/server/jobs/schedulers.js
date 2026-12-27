'use strict';

const schedule = require('node-schedule');

let morningNotificationJob = null;
let eveningNotificationJob = null;
let tokenRefreshJob = null;
let podcastRefreshJob = null;

function scheduleDailyNotifications({ getRandomNotification, sendNotification }) {
  if (process.env.NODE_ENV === 'development') {
    console.info('OneSignal bildirim cronları development ortamında başlatılmadı.');
    return null;
  }

  if (!(process.env.ONESIGNAL_APP_ID && process.env.ONESIGNAL_API_KEY)) {
    console.warn('OneSignal env değişkenleri eksik. Cron başlatılmadı.');
    return null;
  }

  morningNotificationJob?.cancel();
  eveningNotificationJob?.cancel();

  // Gönderim adı planlanan saatten üretilir: aynı anda çalışan sunucu kopyaları (replica, deploy geçişi)
  // aynı adı verir ve OneSignal bildirimi bir kez gönderir (onesignal.service.js createIdempotencyKey).
  const runNotification = async (label, fireDate = new Date()) => {
    console.log(`${label} cron job çalışıyor`);
    const result = await getRandomNotification();
    await sendNotification(
      result.message,
      result.source,
      `daily-notification:${fireDate.toISOString().slice(0, 16)}`
    );
  };

  morningNotificationJob = schedule.scheduleJob(
    { rule: '0 9 * * *', tz: 'Europe/Istanbul' },
    fireDate => runNotification('🌅 Sabah 9:00', fireDate)
  );
  eveningNotificationJob = schedule.scheduleJob(
    { rule: '0 21 * * *', tz: 'Europe/Istanbul' },
    fireDate => runNotification('🌙 Akşam 21:00', fireDate)
  );

  return {
    jobMorning: morningNotificationJob,
    jobEvening: eveningNotificationJob
  };
}

function scheduleTokenRefresh(refreshToken) {
  tokenRefreshJob?.cancel();
  tokenRefreshJob = schedule.scheduleJob('0 * * * *', async () => {
    try {
      await refreshToken();
    } catch (error) {
      console.error('Token refresh failed:', error.message);
    }
  });
  return tokenRefreshJob;
}

// Her gece çalışır; Spotify'a haftada bir gidilir, başarısız kontrol ertesi gece yenilenir (podcast.service.js).
function schedulePodcastRefresh(refreshPodcast) {
  if (process.env.NODE_ENV === 'development') return null;

  podcastRefreshJob?.cancel();
  podcastRefreshJob = schedule.scheduleJob({ rule: '30 4 * * *', tz: 'Europe/Istanbul' }, async () => {
    try {
      const result = await refreshPodcast();
      if (!result) return;
      console.log(`Podcast kontrol edildi: ${result.added} yeni bölüm, toplam ${result.total}`);
      if (result.missing.length > 0) console.warn(`Podcast'te eksik bölümler: ${result.missing.join(', ')}`);
    } catch (error) {
      console.error('Podcast kontrol edilemedi, yarın yeniden denenecek:', error.message);
    }
  });
  return podcastRefreshJob;
}

function stopSchedulers() {
  morningNotificationJob?.cancel();
  eveningNotificationJob?.cancel();
  tokenRefreshJob?.cancel();
  podcastRefreshJob?.cancel();
  morningNotificationJob = null;
  eveningNotificationJob = null;
  tokenRefreshJob = null;
  podcastRefreshJob = null;
}

module.exports = {
  scheduleDailyNotifications,
  schedulePodcastRefresh,
  scheduleTokenRefresh,
  stopSchedulers
};
