'use strict';

const fs = require('fs');
const path = require('path');

// Tefekkür › Dinle › 40'lar: bölümler siteyle yayınlanan `public/40lar.json` dosyasındadır (`scripts/import-kirklar.js`).
// Süren serinin dosyadan sonra çıkan bölümleri kanaldan bulunur (integrations/youtube/episode-finder.js) ve bellekte
// tutulur; sunucu yeniden başlayınca yeniden sorulur. 40 Hadise ve 40 Öncü tamamlandı.
const KIRKLAR_FILE = '40lar.json';
const ONGOING = Object.freeze({ key: '40-hadis', series: '40 Hadis', channelId: 'UCy8aOYFayWzwENIOro8kJnQ' });
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const RETRY_INTERVAL_MS = 30 * 60 * 1000;

function createKirklarService({ findNewEpisodes, publicPath, now = Date.now }) {
  let filePromise = null;
  let added = [];
  let nextCheckAt = 0;

  function readFile() {
    if (!filePromise) {
      filePromise = fs.promises.readFile(path.join(publicPath, KIRKLAR_FILE), 'utf8')
        .then(text => JSON.parse(text).seriler)
        .catch(error => {
          filePromise = null;
          throw error;
        });
    }
    return filePromise;
  }

  // Dosyadaki son bölümden sonrakiler sorulur; yayından kaldırılan bölüm de böylece bir sonraki kontrolde düşer.
  async function checkNewEpisodes() {
    nextCheckAt = now() + CHECK_INTERVAL_MS;
    try {
      const { items } = (await readFile())[ONGOING.key];
      added = await findNewEpisodes({ channelId: ONGOING.channelId, series: ONGOING.series, after: items.at(-1).no });
    } catch (error) {
      nextCheckAt = now() + RETRY_INTERVAL_MS;
      console.warn(`${ONGOING.series} serisinin yeni bölümleri sorulamadı:`, error.message);
    }
  }

  // İstek YouTube'u beklemez: bilinen bölümler hemen verilir, yeniler sonraki isteklerde görünür.
  async function getKirklar() {
    const seriler = await readFile();
    if (now() >= nextCheckAt) checkNewEpisodes();
    const ongoing = seriler[ONGOING.key];
    return { ...seriler, [ONGOING.key]: { ...ongoing, items: [...ongoing.items, ...added] } };
  }

  return { getKirklar };
}

module.exports = { createKirklarService };
