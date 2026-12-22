'use strict';

// Mevcut çevrimdışı kitapları yeniden indirmeden paragraf sınırlarını uygula.
// Kitap metinleri pakete eklenmez. Önizleme veritabanını yalnızca okur.
const fs = require('node:fs');
const path = require('node:path');
const { run } = require('./preview-risale-layout');

function paragraphKey(text) {
  return Array.from(text).reduce((sum, char) => (sum * 31 + char.codePointAt(0)) >>> 0, 7);
}

function buildParagraphs(plans) {
  const entries = new Map();
  for (const { review, noteParagraphs } of plans) {
    if (review.length) throw new Error('Eşleşmeyen hâşiyeler var.');
    for (const [text, starts] of noteParagraphs) {
      const key = paragraphKey(text);
      const previous = entries.get(key);
      if (previous && (previous.text !== text || String(previous.starts) !== String(starts))) {
        throw new Error('Çakışan hâşiye paragrafı: ' + key);
      }
      entries.set(key, { text, starts });
    }
  }
  const rows = Array.from(entries, ([key, { starts }]) => '    ' + key + ': ' + JSON.stringify(starts));
  return [
    '// node scripts/build-risale-paragraphs.js ile üretilir. Konumlar RNK metnine aittir.',
    'window.RoTaKipRisaleParagraphs = {',
    rows.join(',\n'),
    '};', ''
  ].join('\n');
}

if (require.main === module) {
  run([]).then(plans => {
    const output = path.resolve(__dirname, '../src/client/features/articles/book-risale-paragraphs.js');
    fs.writeFileSync(output, buildParagraphs(plans));
  }).catch(error => {
    console.error('Hâşiye paragrafları oluşturulamadı:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { buildParagraphs };
