'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createJobStatusService } = require('../../../src/server/modules/system/job-status.service');

const NOW = new Date('2027-01-02T12:00:00Z');
const hoursAgo = hours => new Date(NOW - hours * 60 * 60 * 1000);

function createService({ site = [], runs = [], locks = [], getCollection } = {}) {
  const updates = [];
  const data = { site_job_status: site, worker_job_locks: locks };
  const service = createJobStatusService({
    getCollection: getCollection || (async name => ({
      find: () => ({ toArray: async () => data[name] }),
      aggregate: () => ({ toArray: async () => runs }),
      updateOne: async (filter, update, options) => { updates.push({ filter, update, options }); }
    })),
    now: () => NOW
  });
  return { service, updates };
}

test('işler soruna göre sıralanır; geciken iş ayrılır, kullanımdan kalkan gösterilmez', async () => {
  const { service } = createService({
    site: [{ _id: 'dropbox-token', lastRunAt: hoursAgo(5), status: 'success' }],
    runs: [
      { _id: 'survey', lastRunAt: hoursAgo(17), status: 'success' },
      { _id: 'backup', lastRunAt: hoursAgo(16), status: 'failed', error: 'already using 500', lastSuccessAt: hoursAgo(90) },
      { _id: 'erp-users', lastRunAt: hoursAgo(24 * 20), status: 'success' }
    ],
    locks: [
      { _id: 'backup', updatedAt: hoursAgo(1) },
      { _id: 'youtube-videos-worker', updatedAt: hoursAgo(40) }
    ]
  });
  const jobs = await service.listJobs();
  assert.deepEqual(jobs.map(job => [job.name, job.state]), [
    ['backup', 'failed'], ['dropbox-token', 'late'], ['survey', 'ok'], ['youtube-videos-worker', 'ok']
  ]);
  assert.equal(jobs[0].error, 'already using 500');
  assert.deepEqual(jobs[0].lastSuccessAt, hoursAgo(90));
});

test('trackJob sonucu değiştirmez; false dönüşünü ve hatayı başarısız yazar', async () => {
  const { service, updates } = createService();
  assert.equal(await service.trackJob('podcast', async value => value)(null), null);
  assert.equal(await service.trackJob('daily-notification', async () => false)(), false);
  await assert.rejects(service.trackJob('podcast', async () => { throw new Error('Spotify kapalı'); })(), /Spotify kapalı/);

  assert.deepEqual(updates.map(({ update }) => update.$set.status), ['success', 'failed', 'failed']);
  assert.deepEqual(updates[0].update.$set.lastSuccessAt, NOW);
  // Başarısız çalışma son başarı zamanını silmez.
  assert.ok(!('lastSuccessAt' in updates[2].update.$set));
  assert.equal(updates[2].update.$set.error, 'Spotify kapalı');
});

test('durum kaydedilemezse iş yine tamamlanır', async t => {
  t.mock.method(console, 'error', () => {});
  const { service } = createService({ getCollection: async () => { throw new Error('DB not ready'); } });
  assert.equal(await service.trackJob('podcast', async () => 'tamam')(), 'tamam');
});
