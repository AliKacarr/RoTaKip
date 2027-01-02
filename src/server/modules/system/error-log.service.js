'use strict';

const { createHash } = require('node:crypto');

/*
 * Sunucu hata günlüğü: süreçteki `console.error` çıktıları (rotalar, zamanlanmış işler, entegrasyonlar) bellekte
 * toplanır ve aralıklarla `server_errors` koleksiyonuna yazılır; admin.html son 24 saati gösterir. Aynı hata saat
 * başına tek kayıttır ve sayacı artar. Kayıtlar 7 gün sonra silinir (config/database-indexes.js).
 */

const ERROR_LOG_COLLECTION = 'server_errors';
const FLUSH_INTERVAL_MS = 10 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const RECENT_WINDOW_MS = 24 * HOUR_MS;
const MAX_BUFFERED = 100;
const MAX_LISTED = 20;
const MAX_MESSAGE_LENGTH = 300;

// İstemcinin bozuk ya da yarım isteği; Express bunları da console.error ile yazar ama sunucu hatası değildir.
const CLIENT_ERROR_PATTERN = /^URIError: |[\\/]node_modules[\\/](?:body-parser|raw-body)[\\/]/;
const SOURCE_PATTERN = /src[\\/]server[\\/][^\s():]+:\d+/;
const CREDENTIALS_PATTERN = /\/\/[^\s/@]+@/g;

function toText(value) {
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  return ['string', 'number'].includes(typeof value) ? String(value) : '';
}

// console.error argümanları → { message, source }; nesneler (istek/yanıt gövdesi olabilir) yazılmaz.
function describeError(args) {
  const text = args.map(value => toText(value).split('\n')[0].trim()).filter(Boolean).join(' ')
    .replace(CREDENTIALS_PATTERN, '//***@');
  const stacks = args.map(value => (value instanceof Error ? value.stack : toText(value))).join('\n');
  if (!text || CLIENT_ERROR_PATTERN.test(stacks)) return null;
  return {
    message: text.slice(0, MAX_MESSAGE_LENGTH),
    source: (stacks.match(SOURCE_PATTERN)?.[0] || '').replaceAll('\\', '/')
  };
}

// Yalnız kimliği ya da sayısı farklı olan hatalar aynı hatadır.
function errorKey({ message, source }) {
  const pattern = message.replace(/[a-f0-9]{24}|\d+/gi, '#');
  return createHash('sha1').update(`${pattern}|${source}`).digest('hex').slice(0, 16);
}

function createErrorLogService({ getCollection, now = () => new Date() }) {
  const buffer = new Map();
  let uninstall = null;
  let flushing = null;

  function record(args) {
    const error = describeError(args);
    if (!error) return;
    const date = now();
    const key = errorKey(error);
    const id = `${date.toISOString().slice(0, 13)}:${key}`;
    const entry = buffer.get(id);
    if (!entry && buffer.size >= MAX_BUFFERED) return;
    buffer.set(id, { ...error, key, count: (entry?.count || 0) + 1, lastAt: date });
  }

  async function writeBuffer() {
    const entries = [...buffer];
    if (!entries.length) return;
    try {
      const collection = await getCollection(ERROR_LOG_COLLECTION);
      await collection.bulkWrite(entries.map(([id, { count, ...fields }]) => ({
        updateOne: { filter: { _id: id }, update: { $set: fields, $inc: { count } }, upsert: true }
      })), { ordered: false });
      // Yazım sürerken yinelenen hatanın yeni sayısı kalır.
      entries.forEach(([id, { count }]) => {
        const entry = buffer.get(id);
        if (entry.count === count) buffer.delete(id);
        else entry.count -= count;
      });
    } catch {
      // Veritabanı kapalıysa kayıtlar bellekte kalır, sonraki turda yeniden denenir (burada console.error döngü kurar).
    }
  }

  function flush() {
    flushing ||= writeBuffer().finally(() => { flushing = null; });
    return flushing;
  }

  function install(target = console) {
    if (uninstall) return;
    const original = target.error;
    target.error = (...args) => {
      original.apply(target, args);
      record(args);
    };
    const timer = setInterval(flush, FLUSH_INTERVAL_MS);
    timer.unref();
    uninstall = () => {
      clearInterval(timer);
      target.error = original;
      uninstall = null;
    };
  }

  // Kapanışta, veritabanı bağlantısı kapatılmadan önce çağrılır.
  async function close() {
    if (!uninstall) return;
    uninstall();
    await flush();
  }

  async function listRecentErrors() {
    const documents = await (await getCollection(ERROR_LOG_COLLECTION))
      .find({ lastAt: { $gt: new Date(now().getTime() - RECENT_WINDOW_MS) } })
      .sort({ lastAt: -1 })
      .toArray();
    const errors = new Map();
    documents.forEach(({ key, message, source, count, lastAt }) => {
      const known = errors.get(key);
      if (known) known.count += count;
      else errors.set(key, { message, source, count, lastAt });
    });
    return [...errors.values()].slice(0, MAX_LISTED);
  }

  return { close, flush, install, listRecentErrors, record };
}

module.exports = { ERROR_LOG_COLLECTION, createErrorLogService, describeError };
