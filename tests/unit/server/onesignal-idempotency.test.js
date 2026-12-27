'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const https = require('node:https');

const {
  createIdempotencyKey,
  sendOneSignalNotification
} = require('../../../src/server/integrations/onesignal/onesignal.service');
const {
  scheduleDailyNotifications,
  stopSchedulers
} = require('../../../src/server/jobs/schedulers');

const ENVIRONMENT = {
  NODE_ENV: 'test',
  ONESIGNAL_APP_ID: 'test-app-id',
  ONESIGNAL_API_KEY: 'test-api-key'
};

function useTestEnvironment(t) {
  const previous = Object.keys(ENVIRONMENT).map(name => [name, process.env[name]]);
  Object.assign(process.env, ENVIRONMENT);
  t.after(() => previous.forEach(([name, value]) => {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }));
}

test('aynı gönderim adı aynı, farklı ad farklı UUID üretir', () => {
  const key = createIdempotencyKey('daily-notification:2026-12-27T06:00');
  assert.match(key, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(createIdempotencyKey('daily-notification:2026-12-27T06:00'), key);
  assert.notEqual(createIdempotencyKey('daily-notification:2026-12-27T18:00'), key);
});

test('OneSignal isteği gönderim adından üretilen idempotency_key taşır', async t => {
  useTestEnvironment(t);
  const payloads = [];
  t.mock.method(https, 'request', (_options, onResponse) => {
    const request = new EventEmitter();
    request.write = body => payloads.push(JSON.parse(body));
    request.end = () => {
      const response = Object.assign(new EventEmitter(), { statusCode: 200, headers: {} });
      onResponse(response);
      response.emit('end');
    };
    return request;
  });

  await sendOneSignalNotification('Birinci metin', 'ayet', 'sabah');
  await sendOneSignalNotification('İkinci metin', 'hadis', 'sabah');
  await sendOneSignalNotification('Adsız metin');

  assert.equal(payloads[0].idempotency_key, createIdempotencyKey('sabah'));
  assert.equal(payloads[1].idempotency_key, payloads[0].idempotency_key);
  assert.equal('idempotency_key' in payloads[2], false);
});

test('günlük bildirim gönderim adını planlanan saatten alır', async t => {
  useTestEnvironment(t);
  t.after(stopSchedulers);
  const sendNames = [];
  const { jobMorning, jobEvening } = scheduleDailyNotifications({
    getRandomNotification: async () => ({ message: 'Test', source: 'vecize' }),
    sendNotification: async (_message, _source, sendName) => sendNames.push(sendName)
  });

  await jobMorning.invoke(new Date('2026-12-27T06:00:00.000Z'));
  await jobMorning.invoke(new Date('2026-12-27T06:00:00.900Z'));
  await jobEvening.invoke(new Date('2026-12-27T18:00:00.000Z'));

  assert.deepEqual(sendNames, [
    'daily-notification:2026-12-27T06:00',
    'daily-notification:2026-12-27T06:00',
    'daily-notification:2026-12-27T18:00'
  ]);
});
