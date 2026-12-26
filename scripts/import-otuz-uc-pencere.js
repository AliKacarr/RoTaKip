'use strict';

// Tefekkür › Oku › Kâinat Kitabı'nın (Otuz Üç Pencere) metnini ve ders videolarını hazırlar.
//
//   node scripts/import-otuz-uc-pencere.js            # public/otuz-uc-pencere.json yazar
//   node scripts/import-otuz-uc-pencere.js --dry-run  # yalnız rapor verir, dosyaya yazmaz
//
// Gerekli ortam değişkenleri: MONGO_URI, DB_NAME (Kitaplık'taki Sözler okunur, veritabanına yazılmaz) ve YOUTUBE_API_KEY.
// Pencere adları ve ders videoları scripts/data/otuz-uc-pencere.js dosyasında elle yazılıdır.
//
// Metin biçimi: `metin` paragraf listesidir; `t` türü (p | ar), `m` parçalarıdır. Parça düz yazı, `{ k }` kalın yazı ya da
// `{ h }` o noktadaki hâşiyedir. Pencerenin başındaki hâşiye `hasiye` alanındadır.

require('dotenv').config({ quiet: true });

const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');

const { parseIsoDurationSeconds } = require('../src/server/shared/youtube-links');
const { DERS_LISTESI, HARIC_DERSLER, PENCERELER, SAYFALAR } = require('./data/otuz-uc-pencere');
const { isPlayable } = require('./import-belgeseller');
const { fetchPlaylistItems, fetchVideoDetails } = require('./import-kuran-videolari');

const OUTPUT_FILE = path.join(__dirname, '..', 'public', 'otuz-uc-pencere.json');
const WINDOW_HEADING = /^[A-ZÇĞİÖŞÜÂÎÛ ]+ PENCERE$/u;
const IHTAR = /^İHTAR(?=\s|$)/u;
const SENTENCE_END = /[.!?…:"”)]$/u;

// Metnin [start, end) aralığı: hâşiyeye dönüşen yerler düğme olur (metni gizlenir), kalın yerler ayrılır.
function partsOf(text, start, end, { notes = [], styles = [] }) {
  const parts = [];
  const push = value => {
    if (!value) return;
    if (typeof value === 'string' && typeof parts.at(-1) === 'string') parts[parts.length - 1] += value;
    else parts.push(value);
  };
  const spans = [
    ...notes.map(note => ({ ...note, note: true })),
    ...styles.filter(style => style.kind === 'bold' && !notes.some(note => style.start < note.end && style.end > note.start))
  ].filter(span => span.start < end && span.end > start).sort((a, b) => a.start - b.start);
  let cursor = start;
  spans.forEach(span => {
    const from = Math.max(start, span.start);
    const to = Math.min(end, span.end);
    push(text.slice(cursor, from));
    if (!span.note) push({ k: text.slice(from, to) });
    else if (span.text && from === span.start) push({ h: span.text });
    cursor = to;
  });
  push(text.slice(cursor, end));
  return parts;
}

const plainText = parts => parts.map(part => (typeof part === 'string' ? part : part.k || '')).join('');

// Kenarlardaki boşlukları atar; yalnız boşluktan oluşan parça kalmaz.
function trimParts(parts) {
  const result = parts.slice();
  if (typeof result[0] === 'string') result[0] = result[0].trimStart();
  if (typeof result.at(-1) === 'string') result[result.length - 1] = result.at(-1).trimEnd();
  return result.filter(part => part !== '');
}

// Kitabın sayfaları → sırayla paragraflar. Sayfa sonunda yarım kalan cümle sonraki sayfadaki devamıyla birleşir.
function paragraphsOf(pages) {
  const paragraphs = [];
  pages.forEach(({ index: sayfa, blocks, risaleLayout = {} }) => {
    blocks.forEach((block, position) => {
      const layout = risaleLayout[position] || {};
      const lines = [...(layout.lines || [])];
      if (lines[0]?.at !== 0) lines.unshift({ at: 0, kind: block.t });
      lines.forEach(({ at, kind }, line) => {
        const parts = trimParts(partsOf(block.text, at, lines[line + 1]?.at ?? block.text.length, layout));
        if (!parts.length) return;
        const previous = paragraphs.at(-1);
        const continues = position === 0 && line === 0 && kind === 'p' && previous?.t === 'p' && previous.sayfa !== sayfa
          && !SENTENCE_END.test(plainText(previous.m));
        if (continues) previous.m = [...previous.m, ' ', ...parts];
        else paragraphs.push({ t: kind, m: parts, sayfa });
      });
    });
  });
  // Birleşen paragrafta yan yana gelen düz parçalar tek parça olur.
  paragraphs.forEach(paragraph => {
    paragraph.m = paragraph.m.reduce((list, part) => {
      if (typeof part === 'string' && typeof list.at(-1) === 'string') list[list.length - 1] += part;
      else list.push(part);
      return list;
    }, []);
  });
  return paragraphs;
}

// Paragraflar → giriş (0. pencere), 33 pencere ve sondaki ihtar (bitiş penceresi).
function buildReading(pages, definitions = PENCERELER) {
  const chapters = [{ key: '0', ad: 'Giriş', list: [] }];
  paragraphsOf(pages).forEach(paragraph => {
    const text = plainText(paragraph.m).trim();
    if (paragraph.t === 'h' && WINDOW_HEADING.test(text)) {
      const no = chapters.length;
      chapters.push({ key: String(no), ad: definitions[no - 1]?.ad, sayfa: paragraph.sayfa, list: [] });
      return;
    }
    // Sözün kendi başlığı sayfada zaten yazar.
    if (paragraph.t === 'h' && chapters.length === 1) return;
    if (IHTAR.test(text)) {
      chapters.push({ key: 'ihtar', ad: 'İhtar', sayfa: paragraph.sayfa, list: [] });
      paragraph.m = trimIhtar(paragraph.m);
    }
    chapters.at(-1).list.push(paragraph);
  });
  return chapters.map(({ key, ad, sayfa, list }) => {
    const [first] = list;
    // Pencerenin başındaki hâşiye başlığa aittir.
    const hasiye = first?.m[0]?.h;
    if (hasiye) first.m = trimParts(first.m.slice(1));
    // Hâşiyeye dönüşen ibareden geriye yalnız ayet sonu işareti kalabilir.
    const metin = list.filter(({ m }) => /[^\s\u06DD]/u.test(plainText(m))).map(({ t, m }) => ({ t, m }));
    const kelime = metin.reduce((total, { m }) => total + plainText(m).split(/\s+/).filter(Boolean).length, 0);
    return { key, ad, sayfa: sayfa || list[0].sayfa, kelime, ...(hasiye ? { hasiye } : {}), metin };
  });
}

function trimIhtar(parts) {
  const [first, ...rest] = parts;
  const text = typeof first === 'string' ? first : first.k;
  const left = text.replace(IHTAR, '');
  return trimParts([left && typeof first !== 'string' ? { k: left } : left, ...rest].filter(Boolean));
}

// Pencere tanımları + video ayrıntıları → "Pencere Dersleri" serisi.
function buildLessons(definitions, details) {
  const items = [];
  const skipped = [];
  definitions.forEach(({ ad, dersler }, index) => {
    dersler.forEach(({ id: videoId, ad: dersAdi = ad }, part) => {
      const video = details.get(videoId);
      const etiket = `${index + 1}. Pencere${dersler.length > 1 ? `, ${part + 1}. ders` : ''}`;
      if (!isPlayable(video)) {
        skipped.push(`${etiket} (${videoId})`);
        return;
      }
      items.push({
        no: items.length + 1,
        pencere: index + 1,
        videoId,
        baslik: dersAdi,
        konu: '',
        sureSaniye: parseIsoDurationSeconds(video.contentDetails.duration),
        etiket,
        kanalAdi: String(video.snippet?.channelTitle || '').trim()
      });
    });
  });
  return { built: { baslik: 'Pencere Dersleri', items }, skipped };
}

async function readPages() {
  const client = new MongoClient(process.env.MONGO_URI);
  try {
    await client.connect();
    return await client.db(process.env.DB_NAME).collection('book_sections')
      .find({ book: 'sozler', index: { $gte: SAYFALAR[0], $lte: SAYFALAR[1] } }, { projection: { _id: 0, index: 1, blocks: 1, risaleLayout: 1 } })
      .sort({ index: 1 }).toArray();
  } finally {
    await client.close();
  }
}

async function main() {
  for (const name of ['MONGO_URI', 'DB_NAME', 'YOUTUBE_API_KEY']) {
    if (!process.env[name]) throw new Error(`${name} tanımlı değil (.env).`);
  }
  const apiKey = process.env.YOUTUBE_API_KEY;
  const ids = PENCERELER.flatMap(({ dersler }) => dersler.map(({ id }) => id));
  const [pages, details, playlist] = await Promise.all([
    readPages(), fetchVideoDetails(ids, apiKey), fetchPlaylistItems(DERS_LISTESI, apiKey)
  ]);

  const bolumler = buildReading(pages);
  if (bolumler.length !== PENCERELER.length + 2) throw new Error(`Beklenen 35 bölüm, bulunan ${bolumler.length}: metin değişmiş.`);
  const { built, skipped } = buildLessons(PENCERELER, details);
  console.log(`${bolumler.length} bölüm, ${bolumler.reduce((total, { kelime }) => total + kelime, 0)} kelime; ${built.items.length} ders`);
  skipped.forEach(text => console.warn(`  Oynatılamıyor, atlandı: ${text}`));
  const known = new Set([...ids, ...Object.keys(HARIC_DERSLER)]);
  playlist.filter(({ contentDetails }) => contentDetails?.videoId && !known.has(contentDetails.videoId)).forEach(item => {
    console.warn(`  Listede yeni video: ${item.snippet?.title} (${item.contentDetails.videoId})`);
  });

  if (process.argv.includes('--dry-run')) {
    console.log('Dry run: dosyaya yazılmadı.');
    return;
  }
  const output = { guncelleme: new Date().toISOString().slice(0, 10), bolumler, seriler: { 'pencere-dersler': built } };
  fs.writeFileSync(OUTPUT_FILE, `${JSON.stringify(output)}\n`);
  console.log(`Yazıldı: ${path.relative(process.cwd(), OUTPUT_FILE)} (${Math.round(fs.statSync(OUTPUT_FILE).size / 1024)} KB)`);
}

if (require.main === module) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { buildLessons, buildReading };
