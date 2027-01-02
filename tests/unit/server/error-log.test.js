'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createErrorLogService, describeError } = require('../../../src/server/modules/system/error-log.service');

function createFixture() {
  const documents = new Map();
  const state = { date: new Date('2027-01-02T10:15:00Z'), failing: false };
  const collection = {
    async bulkWrite(operations) {
      operations.forEach(({ updateOne: { filter, update, upsert } }) => {
        assert.equal(upsert, true);
        const document = documents.get(filter._id) || { count: 0 };
        documents.set(filter._id, { ...document, ...update.$set, count: document.count + update.$inc.count });
      });
    },
    find: ({ lastAt }) => ({
      sort: () => ({
        toArray: async () => [...documents.values()].filter(item => item.lastAt > lastAt.$gt).sort((a, b) => b.lastAt - a.lastAt)
      })
    })
  };
  const service = createErrorLogService({
    getCollection: async () => {
      if (state.failing) throw new Error('DB not ready in time');
      return collection;
    },
    now: () => state.date
  });
  return { documents, service, state };
}

test('hata metni ve kaynağı ayıklanır; nesneler, parolalar ve istemci hataları yazılmaz', () => {
  const error = new Error('bağlanılamadı mongodb://kisi:gizli@sunucu/db');
  error.stack = `Error: x\n    at run (C:\\site\\src\\server\\modules\\users\\user.service.js:12:5)`;
  assert.deepEqual(describeError(['Üyeler alınamadı:', error, { email: 'kisi@example.com' }]), {
    message: 'Üyeler alınamadı: Error: bağlanılamadı mongodb://***@sunucu/db',
    source: 'src/server/modules/users/user.service.js:12'
  });
  assert.equal(describeError(['SyntaxError: Unexpected token\n    at parse (/app/node_modules/body-parser/lib/types/json.js:77:19)']), null);
  assert.equal(describeError([{ gövde: 1 }]), null);
});

test('aynı hata tek kayıtta sayılır, 24 saatten eskisi listelenmez', async () => {
  const { documents, service, state } = createFixture();
  service.record(['Eski hata']);
  await service.flush();
  state.date = new Date('2027-01-03T10:20:00Z');
  service.record(['Grup 12 okunamadı']);
  service.record(['Grup 15 okunamadı']);
  await service.flush();
  state.date = new Date('2027-01-03T11:20:00Z');
  service.record(['Grup 7 okunamadı']);
  await service.flush();

  assert.equal(documents.size, 3);
  const errors = await service.listRecentErrors();
  assert.deepEqual(errors.map(({ message, count }) => [message, count]), [['Grup 7 okunamadı', 3]]);
});

test('veritabanı kapalıyken hatalar bellekte bekler, açılınca yazılır', async () => {
  const { documents, service, state } = createFixture();
  state.failing = true;
  service.record(['Kopma']);
  await service.flush();
  assert.equal(documents.size, 0);
  state.failing = false;
  await service.flush();
  await service.flush();
  assert.deepEqual([...documents.values()].map(item => item.count), [1]);
});

test('kurulum console.error çıktısını korur, kapanışta bekleyenleri yazıp eski haline döner', async () => {
  const { documents, service } = createFixture();
  const printed = [];
  const original = (...args) => printed.push(args);
  const target = { error: original };
  service.install(target);
  target.error('Bir hata', 5);
  await service.close();
  assert.deepEqual(printed, [['Bir hata', 5]]);
  assert.equal(documents.size, 1);
  assert.equal(target.error, original);
});
