'use strict';

// node scripts/import-risale-glossary.js --dry-run | --apply
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { MongoClient } = require('mongodb');
const { GLOSSARIES_COLLECTION } = require('../src/server/modules/books/book.service');

const read = name => readFileSync(path.join(__dirname, 'data', name), 'utf8').replace(/\r\n/g, '\n');
const WORD = /^\p{L}+(?:['’]\p{L}+)*$/u;

function parseEntries(text) {
  const entries = [];
  const seen = new Set();
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const [word, script, definition, variants, extra] = line.split('|');
    const aliases = variants ? variants.split(',') : [];
    if (extra !== undefined || !definition?.trim() || (script && !/^[\p{Script=Arabic}\p{M} ]+$/u.test(script))) {
      throw new Error('Geçersiz madde: ' + word);
    }
    for (const form of [word, ...aliases]) {
      const key = form.normalize('NFC').toLocaleLowerCase('tr').replace(/’/g, "'");
      if (!WORD.test(form) || form.length > 64 || seen.has(key)) {
        throw new Error('Geçersiz veya yinelenen yazım: ' + form);
      }
      seen.add(key);
    }
    entries.push({ word, definition, ...(script && { script }), ...(aliases.length && { aliases }) });
  }
  if (!entries.length) throw new Error('Lügat boş.');
  return entries;
}

function buildGlossary() {
  const entries = parseEntries(read('risale-glossary.txt'));
  const source = {
    name: 'TurkOpenDataOrg / Ottoman2Turkish_dictionary',
    url: 'https://huggingface.co/datasets/TurkOpenDataOrg/Ottoman2Turkish_dictionary/tree/f8f1d49517592ba9435a461984e06662cd42ab34',
    notice: 'RoTaKip, külliyata göre maddeleri seçti, yazım ve anlamları düzenledi, yeni maddeler ve yazım biçimleri ekledi.',
    license: 'Apache 2.0',
    licenseText: read('risale-glossary-license.txt')
  };
  const contentVersion = createHash('sha256').update(JSON.stringify({ source, entries })).digest('hex').slice(0, 16);
  return { _id: 'risale', contentVersion, source, entries };
}

async function main() {
  const mode = process.argv[2];
  if (!['--dry-run', '--apply'].includes(mode)) throw new Error('--dry-run veya --apply seçin.');
  const glossary = buildGlossary();
  console.log(glossary.entries.length, 'madde, sürüm', glossary.contentVersion);
  if (mode !== '--apply') return;
  require('dotenv').config({ quiet: true });
  if (!process.env.DB_NAME || !process.env.MONGO_URI) throw new Error('Veritabanı ayarları eksik.');
  const client = new MongoClient(process.env.MONGO_URI);
  try {
    await client.connect();
    const collection = client.db(process.env.DB_NAME).collection(GLOSSARIES_COLLECTION);
    const current = await collection.findOne({ _id: glossary._id }, { projection: { contentVersion: 1 } });
    if (current?.contentVersion === glossary.contentVersion) return console.log('Lügat zaten güncel.');
    // Tek belge atomik olarak değişir. Eşzamanlı bir aktarımın üzerine yazma.
    const document = { ...glossary, updatedAt: new Date() };
    if (!current) {
      await collection.insertOne(document);
    } else if (!current.contentVersion || !(await collection.replaceOne(current, document)).matchedCount) {
      throw new Error('Lügat sürümü farklı veya eksik. Aktarım durduruldu.');
    }
    console.log('Risale-i Nur lügati kaydedildi.');
  } finally {
    await client.close();
  }
}

if (require.main === module) main().catch(error => {
  console.error('Lügat aktarılamadı:', error.message);
  process.exitCode = 1;
});

module.exports = { buildGlossary, parseEntries };
