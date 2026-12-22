'use strict';

// Ana metin RNK'dan gelir. Obsidian dosyaları metin olarak okunur, HTML çalıştırılmaz.
const fs = require('node:fs');
const path = require('node:path');

const BOOKS = [
  'sozler', 'mektubat', 'lemalar', 'sualar', 'tarihce-i-hayat', 'mesnevi-i-nuriye',
  'isaratul-icaz', 'sikke-i-tasdik-i-gaybi', 'barla-lahikasi', 'kastamonu-lahikasi',
  'emirdag-lahikasi-1', 'emirdag-lahikasi-2', 'asa-yi-musa', 'muhakemat'
];

// Karşılaştırma için noktalama ve harekeler atılır. Okuyucuya özgün metin gider.
const letters = new Map();
function normalizeLetter(char) {
  if (!letters.has(char)) {
    letters.set(char, fold(char));
  }
  return letters.get(char);
}

function fold(value) {
  return value.toLocaleLowerCase('tr').normalize('NFD')
    .replace(/ı/g, 'i').replace(/[^\p{L}\p{Nd}]/gu, '');
}

function plain(value) {
  return value.replace(/<[^>]*>/g, ' ').replace(/!?\[\[([^\]]+)\]\]/g, (_, link) => link.split('|').at(-1))
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\[\^[^\]]+\]/g, '').replace(/[*_]/g, '');
}

function parseChapter(source, file) {
  const input = source.replace(/^\uFEFF/, '').replace(/\r/g, '').replace(/^---\n[\s\S]*?\n---\s*\n/, '');
  // Sonraki tanıma kadar devam eden çok paragraflı hâşiyeleri kesme.
  const parts = input.split(/^\[\^([^\]\n]+)\]:[ \t]*/m);
  const definitions = new Map();
  for (let i = 1; i < parts.length; i += 2) {
    const id = parts[i];
    if (definitions.has(id)) throw new Error('Yinelenen dipnot: ' + file + ' / ' + id);
    definitions.set(id, plain(parts[i + 1]).trim());
  }
  const lines = [];
  const notes = [];
  const styles = [];
  // Obsidian'ın satır içi notları için dosyadaki son numaradan devam et.
  let number = Math.max(0, ...[...definitions.keys()].map(key => Number(key.match(/^hâşiye(\d+)/i)?.[1] || 0)));
  const bodyText = parts[0].replace(/\^\[\s*\**H[âa]şiye:\**\s*([^\]\n]+)\]/giu, (_, value) => {
    const id = 'hâşiye' + ++number;
    definitions.set(id, plain(value).trim());
    return '[^' + id + ']';
  });
  let text = '';
  for (const line of bodyText.split('\n')) {
    const raw = line.trim();
    if (!raw || raw.startsWith('![[') || raw.startsWith('[[')) continue;
    const heading = raw.match(/^(#{1,6})\s+/);
    const content = raw.replace(/^#{1,6}\s+/, '').replace(/<[^>]*>/g, ' ');
    const start = text.length;
    for (const match of content.matchAll(/\[\^(hâşiye(\d+(?:\.\d+)?))\]/giu)) {
      const id = match[1];
      const body = definitions.get(id);
      notes.push({
        file, id, label: match[2], at: start + fold(plain(content.slice(0, match.index))).length, original: body,
        body: fold((body || '').replace(/^H[âa]şiye\s*:\s*/iu, '')),
        alternate: /^(?:Nüsha|İhtar)\s*:/u.test(body) ? fold(body.slice(body.indexOf(':') + 1)) : ''
      });
      definitions.delete(id);
    }
    for (const match of content.matchAll(/(\*\*|\*)([^*\n]+?)\1/g)) {
      const value = fold(plain(match[2]));
      if (!value) continue;
      const at = start + fold(plain(content.slice(0, match.index))).length;
      styles.push({ at, end: at + value.length, kind: match[1] === '**' ? 'bold' : 'italic' });
    }
    const value = plain(content);
    text += fold(value);
    if (text.length === start) continue;
    const arabic = /\p{Script=Arabic}/u.test(value) && !/\p{Script=Latin}/u.test(value);
    lines.push({ at: start, end: text.length, kind: heading ? 'h' : arabic ? 'ar' : 'p' });
  }
  const unused = [...definitions.keys()].filter(id => /^hâşiye/i.test(id));
  return { file, text, lines, styles, notes, unused };
}

function readChapters(root, slug) {
  const index = BOOKS.indexOf(slug);
  if (index < 0) throw new Error('Markdown karşılığı olmayan kitap: ' + slug);
  const prefix = String(index + 1).padStart(2, '0') + ' ';
  const folders = fs.readdirSync(root).filter(name => name.startsWith(prefix) && fs.statSync(path.join(root, name)).isDirectory());
  if (folders.length !== 1 || fold(folders[0].slice(3)) !== fold(slug)) {
    throw new Error('Kitap klasörü doğrulanamadı: ' + slug);
  }
  const folder = path.join(root, folders[0]);
  const files = fs.readdirSync(folder).filter(name => name.endsWith('.md') &&
    (!/^0+ /u.test(name) || name === '00 Mukaddeme.md')).sort();
  if (!files.length) throw new Error('Bölüm bulunamadı: ' + slug);
  return files.map(file => parseChapter(fs.readFileSync(path.join(folder, file), 'utf8'), file));
}

module.exports = { BOOKS, fold, normalizeLetter, parseChapter, readChapters };
