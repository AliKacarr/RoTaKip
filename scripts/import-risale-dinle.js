'use strict';

// Tefekkür > Dinle > Risale-i Nur bölümünün kitaplarını Rnk Neşriyat'ın YouTube oynatma listelerinden hazırlar.
//
//   node scripts/import-risale-dinle.js            # oynatma listelerini okur, public/risale-dinle.json yazar
//   node scripts/import-risale-dinle.js --dry-run  # yalnız rapor verir, dosyaya yazmaz
//
// Gerekli ortam değişkeni: YOUTUBE_API_KEY (.env). Çıktı statik dosya olarak sunulur; biçimi video-serileri.json ile
// aynıdır ve aynı oynatıcı okur (tefekkur-seri.js). Kitaplar Kitaplık sekmesindeki Risale kitaplarıyla aynı baskıdır:
// `key` oradaki kitap adresidir (`?kitap=<key>`), sayfa numaraları da tutar.
//
// Rnk'nın her listesinde kitabı önce tek kişi baştan sona okur, ardından başka okuyucuların ikinci okumaları gelir.
// Yalnız ilk okuma alınır; video başlığının sonundaki "[A.Köseoğlu]" okuyanı belirtir.

require('dotenv').config();

const fs = require('fs');
const path = require('path');

const { parseIsoDurationSeconds } = require('../src/server/shared/youtube-links');
const { fetchPlaylistItems, fetchVideoDetails } = require('./import-kuran-videolari');

const OUTPUT_FILE = path.join(__dirname, '..', 'public', 'risale-dinle.json');
const PLAYABLE_PRIVACY = new Set(['public', 'unlisted']);
const OKUYANLAR = Object.freeze({ 'A.Köseoğlu': 'Abdullah Köseoğlu', 'M.Akçay': 'M. Akçay' });

// `okuyan`: kitabı baştan sona okuyan (verilmezse A.Köseoğlu). `ekler`: onun okumadığı, başka okuyucudan alınan bölüm
// (`once`: başlığı bununla başlayan bölümden önce gelir). `adlar`: bölümün yaygın adı (anahtar, bölümün numarası).
// `duzelt`: yalnız o kitaba özgü başlık düzeltmesi. Uzun bölümler videolara bölünmüştür; bunlara "parça" denir, çünkü
// "kısım" risalelerin kendi bölüm adıdır ("Yirmi Dokuzuncu Mektup, 1. Kısım, 2. parça").
const KITAPLAR = Object.freeze([
  {
    key: 'sozler',
    baslik: 'Sözler',
    playlistId: 'PLrOka2-B5xm1-DeNeW-rITwWbyLSTlE72',
    expected: 121,
    ekler: { okuyan: 'M.Akçay', baslik: /^Lemaat/, once: 'Konferans' },
    adlar: {
      10: 'Haşir Risalesi',
      25: 'Mu\'cizat-ı Kur\'aniye Risalesi',
      26: 'Kader Risalesi',
      27: 'İçtihad Risalesi',
      28: 'Cennet Risalesi',
      30: 'Ene ve Zerre Risalesi',
      31: 'Mi\'rac Risalesi',
      33: 'Pencereler Risalesi'
    }
  },
  {
    key: 'mektubat',
    baslik: 'Mektubat',
    playlistId: 'PLrOka2-B5xm0KsRKzZD0i850vfHr_qhNY',
    expected: 80,
    adlar: { 19: 'Mu\'cizat-ı Ahmediye Risalesi', 22: 'Uhuvvet Risalesi', '29/2. Kısım': 'Ramazan Risalesi' }
  },
  {
    key: 'lemalar',
    baslik: 'Lem\'alar',
    playlistId: 'PLrOka2-B5xm09GNVTVtlP05NIuzHKbPTR',
    expected: 77,
    adlar: {
      10: 'Şefkat Tokatları Risalesi',
      11: 'Sünnet-i Seniyye Risalesi',
      19: 'İktisat Risalesi',
      20: 'İhlas Risalesi',
      21: 'İhlas Risalesi',
      23: 'Tabiat Risalesi',
      24: 'Tesettür Risalesi',
      25: 'Hastalar Risalesi',
      26: 'İhtiyarlar Risalesi'
    }
  },
  {
    key: 'sualar',
    baslik: 'Şualar',
    playlistId: 'PLrOka2-B5xm29B2uzScy7uIjkYE5frfBp',
    expected: 101,
    adlar: { 3: 'Münacat Risalesi', 7: 'Âyetü\'l-Kübra Risalesi', 11: 'Meyve Risalesi', 15: 'Elhüccetü\'z-Zehra Risalesi' }
  },
  { key: 'tarihce-i-hayat', baslik: 'Tarihçe-i Hayat', playlistId: 'PLrOka2-B5xm1LQsk6sK3D2ICnyUtp2Ca9', expected: 86 },
  { key: 'mesnevi-i-nuriye', baslik: 'Mesnevî-i Nuriye', playlistId: 'PLrOka2-B5xm2RG8e4zu73I1CUMCeP61Gx', expected: 27 },
  { key: 'isaratul-icaz', baslik: 'İşaratü\'l-İ\'caz', playlistId: 'PLrOka2-B5xm0ZmRPtgXY392zyu4iTjULy', expected: 42 },
  { key: 'asa-yi-musa', baslik: 'Asâ-yı Mûsa', playlistId: 'PLrOka2-B5xm0tBFbzlst1xrCoH8cHUcNh', expected: 47 },
  { key: 'sikke-i-tasdik-i-gaybi', baslik: 'Sikke-i Tasdik-i Gaybî', playlistId: 'PLrOka2-B5xm1Z2Jigt0FKndnaGdH5WPP9', expected: 27, duzelt: nameSikke },
  { key: 'barla-lahikasi', baslik: 'Barla Lâhikası', playlistId: 'PLrOka2-B5xm110no7eGPdEMBDGyWsH8nw', expected: 40 },
  { key: 'kastamonu-lahikasi', baslik: 'Kastamonu Lâhikası', playlistId: 'PLrOka2-B5xm0iHn55bVIiD6AZnYAgbUiq', expected: 26 },
  { key: 'emirdag-lahikasi-1', baslik: 'Emirdağ Lâhikası 1', playlistId: 'PLrOka2-B5xm3heK3Nd7hsT-O7WTxdCnVT', expected: 33 },
  { key: 'emirdag-lahikasi-2', baslik: 'Emirdağ Lâhikası 2', playlistId: 'PLrOka2-B5xm3zU6doKXZuxWPGlzNlWHMw', expected: 28 },
  { key: 'muhakemat', baslik: 'Muhakemat', playlistId: 'PLrOka2-B5xm1udw7OpZjNeU6nCRu_Orve', expected: 22, okuyan: 'M.Akçay' },
  { key: 'iman-ve-kufur-muvazeneleri', baslik: 'İman ve Küfür Muvazeneleri', playlistId: 'PLrOka2-B5xm2wj79Bfhov2CmiylLAFAGZ', expected: 33 }
]);

const BIRLER = ['', 'Birinci', 'İkinci', 'Üçüncü', 'Dördüncü', 'Beşinci', 'Altıncı', 'Yedinci', 'Sekizinci', 'Dokuzuncu'];
const ONLAR = ['', 'On', 'Yirmi', 'Otuz'];
const TAM_ONLAR = ['', 'Onuncu', 'Yirminci', 'Otuzuncu'];

// 1 → "Birinci", 20 → "Yirminci", 23 → "Yirmi Üçüncü" (1–39).
function ordinalTr(number) {
  const tens = Math.floor(number / 10);
  const ones = number % 10;
  if (ones === 0) return TAM_ONLAR[tens];
  return [ONLAR[tens], BIRLER[ones]].filter(Boolean).join(' ');
}

// Sikke-i Tasdik-i Gaybî'de "Parlak Fıkralar" başlıklı iki ayrı bölüm vardır; kitaptaki adlarıyla ayrılır.
function nameSikke(entry) {
  if (entry.baslik !== 'Parlak Fıkralar') return entry;
  return { ...entry, baslik: `Parlak Fıkralar, ${entry.sira < 18 ? 'Mühim Parçalar' : 'Güzel Mektuplar'}` };
}

// Kalıba uymayan başlıklar (kitap kodu ve okuyan çıkarıldıktan sonraki hâliyle).
const OZEL_BASLIKLAR = Object.freeze({
  '14.Lem\'anın 2.Makamı': { baslik: 'On Dördüncü Lem\'anın İkinci Makamı', birim: 14 },
  '14.Söz Hatime, Zeyl': { baslik: 'On Dördüncü Söz', birim: 14, konu: 'Hatime ve Zeyl' },
  '26.Söz Hatime, Zeyl': { baslik: 'Yirmi Altıncı Söz', birim: 26, konu: 'Hatime ve Zeyl' },
  '30-33.Mektup, Takriz': { baslik: '30–33. Mektup ve Takriz', birim: 30 },
  'Mukaddime, 1.Kısım 1.Mesele': { baslik: 'Meyve Risalesi', konu: 'Mukaddime, 1. Mesele' }
});

// "1-3.Hakikat" → "1–3. Hakikat", "1.Şule 1.Şua - 2" → "1. Şule 1. Şua, 2. parça", "A.Kübra" → "Âyetü'l-Kübra".
function tidyTopic(text) {
  return String(text || '')
    .replace(/A\.Kübra/g, 'Âyetü\'l-Kübra')
    .replace(/Tabiat R\./g, 'Tabiat Risalesi')
    .replace(/(\d+)-(\d+)\./g, '$1–$2.')
    .replace(/(\d)\.(?=\p{L})/gu, '$1. ')
    .replace(/\s+-\s+(\d+)$/, ', $1. parça')
    .replace(/\s+-\s+/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Rnk'nın video başlığını çözer:
//   "16 - 10.Söz - 06 (1-3.Hakikat)  [A.Köseoğlu]" → { sira: 16, okuyan: 'A.Köseoğlu', baslik: 'Onuncu Söz', birim: 10, konu: '1–3. Hakikat' }
//   "4 - Barla-04 (s24-33)  [A.Köseoğlu]"          → { sira: 4, …, baslik: 'Sayfa 24–33', konu: '', sayfa: [24, 33] }
// Okuyanı yazılmayan (ikinci okuma) ya da bu biçimde olmayan başlık için null döner.
function parseTitle(rawTitle) {
  const match = /^\s*(\d+)\s*-\s*(.*?)\s*\[([^\]]+)\]\s*$/.exec(rawTitle || '');
  if (!match) return null;
  const result = { sira: Number(match[1]), okuyan: match[3].trim(), baslik: '', konu: '' };
  let rest = match[2]
    // "Stg-08 (s70-79) (1.Şua - 1)": bu kitapta bölümün adı parantez içindedir.
    .replace(/^(Stg-\d+ \(s\d+-\d+\)) \((.+)\)$/, '$1 $2')
    .replace(/^(?:Tr|Ms|İkm|Stg|İ|Barla|Kastamonu|Emirdağ\d?)-\d+\s*/, '')
    .replace(/Bed[iı]uzzaman/g, 'Bediüzzaman')
    .replace(/R\.Nur/g, 'Risale-i Nur')
    .replace(/’/g, '\'');

  const topics = [];
  rest = rest.replace(/\(([^)]*)\)/g, (_all, inner) => {
    const pages = /^s(\d+)-(\d+)$/.exec(inner.trim());
    if (pages) result.sayfa = [Number(pages[1]), Number(pages[2])];
    else if (inner.trim()) topics.push(tidyTopic(inner));
    return ' ';
  }).replace(/\s+/g, ' ').trim();

  let part = 0;
  rest = rest.replace(/\s*-\s*(\d+)$/, (_all, number) => {
    part = Number(number);
    return '';
  }).trim();

  let tail = '';
  const special = Object.hasOwn(OZEL_BASLIKLAR, rest) ? OZEL_BASLIKLAR[rest] : null;
  const unit = /^(\d+)\.(Söz|Mektup|Lem'a|Şua|Makale|Hüccet-i İmaniye)(?:'ün)?(?:\s+(.*))?$/.exec(rest);
  const meyve = /^1\.Kısım (.+)$/.exec(rest);
  if (special) {
    result.baslik = special.baslik;
    if (special.birim) result.birim = special.birim;
    tail = special.konu || '';
  } else if (unit) {
    result.baslik = `${ordinalTr(Number(unit[1]))} ${unit[2]}`;
    result.birim = Number(unit[1]);
    tail = tidyTopic(unit[3] === 'Zeyli' ? 'Zeyl' : unit[3]);
  } else if (meyve) {
    result.baslik = 'Meyve Risalesi';
    tail = tidyTopic(meyve[1]);
  } else if (rest) {
    result.baslik = rest;
  } else if (result.sayfa) {
    result.baslik = `Sayfa ${result.sayfa[0]}–${result.sayfa[1]}`;
  }
  // Parça numarası yalnız parçanın kendi adı yoksa yazılır ("10.Söz - 05 (Mukaddime)" → "Mukaddime").
  if (part && topics.length === 0) topics.push(`${part}. parça`);
  result.konu = [tail, ...topics].filter(Boolean).join(', ');
  return result.baslik ? result : null;
}

// Aynı adı taşıyan bölümler ("2. Makam", "2. Makam") numaralanır; yaygın risale adı konunun başına gelir.
function nameEpisodes(entries, adlar = {}) {
  const keyOf = entry => `${entry.baslik}|${entry.konu}`;
  const counts = new Map();
  entries.forEach(entry => counts.set(keyOf(entry), (counts.get(keyOf(entry)) || 0) + 1));
  const seen = new Map();
  return entries.map(entry => {
    const key = keyOf(entry);
    const order = (seen.get(key) || 0) + 1;
    seen.set(key, order);
    const konu = counts.get(key) > 1 ? [entry.konu, `${order}. parça`].filter(Boolean).join(', ') : entry.konu;
    // İkinci Makam gibi başka esere ait başlıklar ("On Dördüncü Lem'anın…") aynı numarayı taşısa da ad almaz.
    const named = entry.birim && entry.baslik.startsWith(`${ordinalTr(entry.birim)} `);
    const ad = named ? (adlar[`${entry.birim}/${entry.konu}`] || adlar[entry.birim]) : '';
    return { ...entry, konu: [ad, konu].filter(Boolean).join(', ') };
  });
}

// Oynatma listesindeki videolardan kitabın okuma sırasını kurar.
function selectReading(videos, kitap) {
  const parsed = videos.map(video => ({ ...video, ...parseTitle(video.title) })).filter(video => video.baslik);
  const bySira = (a, b) => a.sira - b.sira;
  const reading = parsed.filter(video => video.okuyan === (kitap.okuyan || 'A.Köseoğlu')).sort(bySira);
  if (kitap.ekler) {
    const extras = parsed.filter(video => video.okuyan === kitap.ekler.okuyan && kitap.ekler.baslik.test(video.baslik)).sort(bySira);
    const position = reading.findIndex(video => video.baslik.startsWith(kitap.ekler.once));
    reading.splice(position === -1 ? reading.length : position, 0, ...extras);
  }
  return nameEpisodes(kitap.duzelt ? reading.map(kitap.duzelt) : reading, kitap.adlar);
}

async function buildBook(kitap, apiKey) {
  const playlistItems = await fetchPlaylistItems(kitap.playlistId, apiKey);
  const videos = playlistItems.map(entry => ({ videoId: entry.contentDetails?.videoId, title: entry.snippet?.title }));
  const reading = selectReading(videos, kitap);
  const details = await fetchVideoDetails(reading.map(entry => entry.videoId).filter(Boolean), apiKey);
  const okuyan = kitap.okuyan || 'A.Köseoğlu';
  const items = [];
  const skipped = [];
  reading.forEach(entry => {
    const video = details.get(entry.videoId);
    const sureSaniye = parseIsoDurationSeconds(video?.contentDetails?.duration);
    const playable = video?.status?.embeddable === true && PLAYABLE_PRIVACY.has(video.status.privacyStatus) && sureSaniye > 0;
    if (!playable) {
      skipped.push(entry.title);
      return;
    }
    items.push({
      no: items.length + 1,
      videoId: entry.videoId,
      baslik: entry.baslik,
      ...(entry.konu ? { konu: entry.konu } : {}),
      ...(entry.birim ? { birim: entry.birim } : {}),
      ...(entry.sayfa ? { sayfa: entry.sayfa } : {}),
      ...(entry.okuyan !== okuyan ? { okuyan: OKUYANLAR[entry.okuyan] || entry.okuyan } : {}),
      sureSaniye
    });
  });
  const book = {
    baslik: kitap.baslik,
    okuyan: OKUYANLAR[okuyan] || okuyan,
    kanalAdi: String(playlistItems[0]?.snippet?.videoOwnerChannelTitle || '').trim(),
    oynatmaListesi: kitap.playlistId,
    items
  };
  return { book, skipped };
}

// Okunur kalsın diye her bölüm tek satıra yazılır.
function serialize(output) {
  const books = Object.entries(output.seriler).map(([key, { items, ...book }]) => {
    const head = JSON.stringify(book).slice(0, -1);
    return `    ${JSON.stringify(key)}: ${head},"items":[\n${items.map(item => `      ${JSON.stringify(item)}`).join(',\n')}\n    ]}`;
  });
  return `{\n  "guncelleme": ${JSON.stringify(output.guncelleme)},\n  "seriler": {\n${books.join(',\n')}\n  }\n}\n`;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) throw new Error('YOUTUBE_API_KEY tanımlı değil (.env).');

  const seriler = {};
  let incomplete = false;
  const built = await Promise.all(KITAPLAR.map(kitap => buildBook(kitap, apiKey)));
  KITAPLAR.forEach((kitap, index) => {
    const { book, skipped } = built[index];
    seriler[`risale-${kitap.key}`] = book;
    const hours = (book.items.reduce((sum, item) => sum + item.sureSaniye, 0) / 3600).toFixed(1);
    console.log(`${kitap.baslik}: ${book.items.length}/${kitap.expected} bölüm, ${hours} saat (${book.okuyan})`);
    skipped.forEach(title => console.warn(`  Oynatılamıyor, atlandı: ${title}`));
    if (book.items.length !== kitap.expected) {
      incomplete = true;
      console.warn(`  Uyarı: ${kitap.expected} bölüm bekleniyordu.`);
    }
  });

  if (dryRun) {
    console.log('Dry run: dosyaya yazılmadı.');
    return;
  }
  fs.writeFileSync(OUTPUT_FILE, serialize({ guncelleme: new Date().toISOString().slice(0, 10), seriler }), 'utf8');
  console.log(`Yazıldı: ${path.relative(process.cwd(), OUTPUT_FILE)}${incomplete ? ' (eksik bölümler var, yukarıdaki uyarılara bakın)' : ''}`);
}

if (require.main === module) {
  main().catch(error => {
    console.error('Beklenmeyen hata:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { KITAPLAR, nameEpisodes, ordinalTr, parseTitle, selectReading };
