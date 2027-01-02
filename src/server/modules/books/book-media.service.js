'use strict';

const fs = require('fs');
const path = require('path');
const { foldText } = require('../../shared/text-search');

// Kitap bölümlerinin sesli okuması (public/risale-dinle.json) ve ders videoları (Nur Penceresi): Kitaplık okuyucusu
// bölümün başına "Dinle / İzle" bağlantısı koyar. Bölümler adlarıyla eşleşir. Kitabın künyesinden ayrı
// adrestedir: telefona indirilmiş kitabın künyesi eski paketten gelir. Kur'an'da surelerin okuyuculara göre kayıtları
// verilir (public/kuran-videolari.json, Tefekkür › Kur'an-ı Kerim'in listesi).
const AUDIO_FILE = 'risale-dinle.json';
const QURAN_AUDIO_FILE = 'kuran-videolari.json';
const MEDIA_BOOKS = Object.freeze(['sozler', 'mektubat', 'lemalar', 'sualar']);
const QURAN_BOOKS = Object.freeze(['kuran-i-kerim', 'mealli-kuran-i-kerim']);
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

// "Onuncu Söz (Haşir Bahsi)" → "onuncu soz": kayıtlar bölümün kısa adını taşır.
function unitName(title) {
  return foldText(title.replace(/\s*\([^)]*\)/g, ''));
}

function buildUnits({ toc, audioItems, categories }) {
  const audio = groupAudio(audioItems);
  const isRoot = ({ level }) => (level || 1) === 1;
  const roots = new Set(toc.filter(isRoot).map(({ title }) => unitName(title)));
  const nested = new Set();
  return toc.flatMap(unit => {
    const title = unitName(unit.title);
    // Başka bölümün altında duran ama kendi ses kaydı olan başlık (Birinci Söz › On Dördüncü Lem'anın İkinci Makamı).
    // "Mukaddime", "Zeyl" gibi yalın adlar her bölümde geçer; onlar bölüm sayılmaz.
    if (!isRoot(unit)) {
      if (roots.has(title) || nested.has(title) || !audio.has(title) || title.split(' ').length < 3) return [];
      nested.add(title);
    }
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

// Surenin kayıtları: `ids` her okuyucunun videosu, `lists` okuyucu listesinin anahtarına göre süre (saniye).
function buildSureUnits({ toc, lists }) {
  const recitations = Object.entries(lists).filter(([, list]) => list.tur === 'sure');
  return toc.flatMap(({ index, title }) => {
    const audio = { ids: [], lists: {} };
    for (const [key, { items }] of recitations) {
      const item = items.find(({ no }) => no === index);
      if (!item) continue;
      audio.ids.push(item.videoId);
      audio.lists[key] = Number(item.sureSaniye) || 0;
    }
    return audio.ids.length ? [{ title, sure: index, audio }] : [];
  });
}

function createBookMediaService({ getBook, listNurSections, publicPath }) {
  const files = new Map();

  function readPublicJson(name) {
    if (!files.has(name)) {
      files.set(name, fs.promises.readFile(path.join(publicPath, name), 'utf8')
        .then(JSON.parse)
        .catch(error => {
          files.delete(name);
          throw error;
        }));
    }
    return files.get(name);
  }

  // Bağlantısı olmayan kitapta null.
  async function getBookMedia(slug) {
    const quran = QURAN_BOOKS.includes(slug);
    if (!quran && !MEDIA_BOOKS.includes(slug)) return null;
    const book = await getBook(slug);
    if (!book) return null;
    if (quran) {
      const { listeler } = await readPublicJson(QURAN_AUDIO_FILE);
      return { series: 'kuran', units: buildSureUnits({ toc: book.toc || [], lists: listeler || {} }) };
    }
    const series = `risale-${slug}`;
    // Videolar alınamazsa ses bağlantıları yine gösterilir.
    const [{ seriler: audio = {} }, categories] = await Promise.all([
      readPublicJson(AUDIO_FILE),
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

module.exports = { MEDIA_BOOKS, QURAN_BOOKS, buildSureUnits, buildUnits, createBookMediaService };
