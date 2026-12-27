'use strict';

const fs = require('fs');
const path = require('path');
const { foldText } = require('../../shared/text-search');

// Kitap bölümlerinin sesli okuması (public/risale-dinle.json) ve ders videoları (Nur Penceresi): Kitaplık okuyucusu
// bölümün başına "Dinle / İzle" bağlantısı koyar. Bölümler adlarıyla eşleşir. Kitabın künyesinden ayrı
// adrestedir: telefona indirilmiş kitabın künyesi eski paketten gelir.
const AUDIO_FILE = 'risale-dinle.json';
const MEDIA_BOOKS = Object.freeze(['sozler', 'mektubat', 'lemalar', 'sualar']);
// Fihrist bölümleri okunup dinlenecek metin değildir.
const SKIPPED = new Set(['fihrist']);
// Sitede başka yazılan bölüm adları (katlanmış).
const VIDEO_ALIASES = Object.freeze({ lemaat: 'lemeat' });

function groupAudio(items) {
  const groups = new Map();
  for (const item of items) {
    const key = foldText(item.baslik);
    if (!groups.has(key)) groups.set(key, { seconds: 0, ids: [] });
    const group = groups.get(key);
    group.seconds += Number(item.sureSaniye) || 0;
    group.ids.push(item.videoId);
  }
  return groups;
}

// "On Beşinci Şua" bölümünün kategorisi "On Beşinci Şuâ ve El-Hüccetü'z-Zehra" da olabilir.
function findVideos(categories, title) {
  const name = VIDEO_ALIASES[title] || title;
  const found = categories.find(({ ad }) => foldText(ad) === name)
    || categories.find(({ ad }) => foldText(ad).startsWith(`${name} `));
  return found && found.sayi > 0 ? { key: found.anahtar, count: found.sayi } : null;
}

function buildUnits({ toc, audioItems, categories }) {
  const audio = groupAudio(audioItems);
  return toc.filter(({ level }) => (level || 1) === 1).flatMap(unit => {
    const title = foldText(unit.title);
    if (SKIPPED.has(title)) return [];
    const sound = audio.get(title) || null;
    const video = findVideos(categories, title);
    if (!sound && !video) return [];
    return [{
      title: unit.title,
      page: unit.page,
      block: Number.isInteger(unit.block) ? unit.block : null,
      ...(sound ? { audio: sound } : {}),
      ...(video ? { video } : {})
    }];
  });
}

function createBookMediaService({ getBook, listNurSections, publicPath }) {
  let audioPromise = null;

  function readAudio() {
    audioPromise ||= fs.promises.readFile(path.join(publicPath, AUDIO_FILE), 'utf8')
      .then(text => JSON.parse(text).seriler || {})
      .catch(error => {
        audioPromise = null;
        throw error;
      });
    return audioPromise;
  }

  // Bağlantısı olmayan kitapta null.
  async function getBookMedia(slug) {
    if (!MEDIA_BOOKS.includes(slug)) return null;
    const book = await getBook(slug);
    if (!book) return null;
    const series = `risale-${slug}`;
    // Videolar alınamazsa ses bağlantıları yine gösterilir.
    const [audio, categories] = await Promise.all([
      readAudio(),
      listNurSections(slug).catch(error => {
        console.warn('Kitabın ders videoları alınamadı:', error.message);
        return [];
      })
    ]);
    return {
      series,
      units: buildUnits({ toc: book.toc || [], audioItems: audio[series]?.items || [], categories })
    };
  }

  return { getBookMedia };
}

module.exports = { MEDIA_BOOKS, buildUnits, createBookMediaService };
