'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { AccessLog, LoginLog, SiteActivityLog } = require('../../../src/server/modules/activity/activity.models');
const { createActivityService } = require('../../../src/server/modules/activity/activity.service');
const { registerActivityRoutes } = require('../../../src/server/modules/activity/activity.routes');

test('üç kayıt türü ve tekrar kontrolleri hesap adını, misafirde IP adresini kullanır', async t => {
  const posts = new Map();
  const app = {
    get() {}, delete() {},
    post(path, ...handlers) { posts.set(path, handlers.at(-1)); }
  };
  const service = createActivityService({ getSessionAccount: async req => req.account });
  registerActivityRoutes(app, { ...service, AccessLog, LoginLog, isSafeGroupId: () => true });
  const saved = [];
  const queried = [];
  for (const Model of [AccessLog, LoginLog, SiteActivityLog]) {
    t.mock.method(Model, 'findOne', query => {
      queried.push([Model.modelName, query.ipAddress]);
      return { select() { return this; }, lean: async () => null };
    });
    t.mock.method(Model.prototype, 'save', async function save() {
      saved.push([Model.modelName, this.ipAddress]);
    });
  }

  for (const account of [{ username: 'hesabim' }, null]) {
    const req = {
      account, ip: '203.0.113.7', headers: {},
      body: { groupId: 'grup1', username: 'gruptaki-ad', actor: 'istemci', ipAddress: '192.0.2.1' }
    };
    for (const path of ['/api/log-unauthorized', '/api/visit-event', '/api/log-visit']) {
      await posts.get(path)(req, { json: result => assert.equal(result.success, true) });
    }
  }
  const expected = ['hesabim', '203.0.113.7'].flatMap(actor =>
    [AccessLog, LoginLog, SiteActivityLog, LoginLog, SiteActivityLog].map(Model => [Model.modelName, actor])
  );
  assert.deepEqual(saved, expected);
  assert.deepEqual(queried, expected);
});

test('hesap sorgusu başarısız olursa oturum misafir sayılmaz', async () => {
  const error = new Error('Hesap sorgulanamadı');
  const service = createActivityService({ getSessionAccount: async () => { throw error; } });
  await assert.rejects(service.resolveLogActor({ ip: '203.0.113.7' }), error);
});
