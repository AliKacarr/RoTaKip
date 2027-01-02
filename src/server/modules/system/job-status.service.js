'use strict';

/*
 * Arka plan işlerinin son durumu (admin.html). Sitenin kendi işleri (jobs/schedulers.js) `site_job_status`
 * koleksiyonunda iş başına tek belgedir. Yedekleme, anket, YouTube gibi işleri dışarıdaki süreç yürütür ve
 * `worker_job_runs` / `worker_job_locks` koleksiyonlarına yazar; bunlar yalnız okunur.
 */

const SITE_JOBS = 'site_job_status';
const WORKER_RUNS = 'worker_job_runs';
const WORKER_LOCKS = 'worker_job_locks';

const HOUR_MS = 60 * 60 * 1000;
// İşin en geç bu kadar saatte bir çalışması beklenir; aşılırsa "gecikti" sayılır.
const MAX_AGE_HOURS = Object.freeze({ 'dropbox-token': 3, 'daily-notification': 14 });
const DEFAULT_MAX_AGE_HOURS = 30;
// Kilit kaydı yalnız son çalışma zamanını verir, işin sıklığı bilinmez.
const LOCK_MAX_AGE_HOURS = 48;
// Bu süredir hiç çalışmamış iş kullanımdan kalkmıştır, gösterilmez.
const RETIRED_AFTER_MS = 14 * 24 * HOUR_MS;
const MAX_ERROR_LENGTH = 300;

const STATE_ORDER = ['failed', 'late', 'ok'];

function createJobStatusService({ getCollection, now = () => new Date() }) {
  async function recordRun(name, succeeded, error) {
    const date = now();
    try {
      await (await getCollection(SITE_JOBS)).updateOne({ _id: name }, {
        $set: {
          lastRunAt: date,
          status: succeeded ? 'success' : 'failed',
          error: String(error?.message || '').slice(0, MAX_ERROR_LENGTH),
          ...(succeeded ? { lastSuccessAt: date } : {})
        }
      }, { upsert: true });
    } catch (recordError) {
      console.error(`İş durumu kaydedilemedi (${name}):`, recordError);
    }
  }

  // İşi sarar: `false` dönmesi ya da hata fırlatması başarısızlıktır; sonucu ve hatayı değiştirmez.
  function trackJob(name, task) {
    return async (...args) => {
      try {
        const result = await task(...args);
        await recordRun(name, result !== false);
        return result;
      } catch (error) {
        await recordRun(name, false, error);
        throw error;
      }
    };
  }

  async function listWorkerRuns() {
    return (await getCollection(WORKER_RUNS)).aggregate([
      { $sort: { startedAt: -1 } },
      {
        $group: {
          _id: '$jobName',
          lastRunAt: { $first: '$startedAt' },
          status: { $first: '$status' },
          error: { $first: '$error' },
          lastSuccessAt: { $max: { $cond: [{ $eq: ['$status', 'success'] }, '$startedAt', null] } }
        }
      }
    ]).toArray();
  }

  async function listWorkerLocks() {
    const locks = await (await getCollection(WORKER_LOCKS)).find({}).toArray();
    return locks.map(lock => ({ _id: lock._id, lastRunAt: lock.updatedAt, maxAgeHours: LOCK_MAX_AGE_HOURS }));
  }

  function toPublicJob({ _id, lastRunAt, status, error, lastSuccessAt, maxAgeHours }) {
    const limit = (maxAgeHours || MAX_AGE_HOURS[_id] || DEFAULT_MAX_AGE_HOURS) * HOUR_MS;
    const isLate = now() - new Date(lastRunAt) > limit;
    const state = status === 'failed' ? 'failed' : (isLate ? 'late' : 'ok');
    return {
      name: _id,
      state,
      lastRunAt,
      lastSuccessAt: lastSuccessAt || null,
      error: state === 'failed' ? String(error || '').slice(0, MAX_ERROR_LENGTH) : ''
    };
  }

  async function listJobs() {
    const [siteJobs, runs, locks] = await Promise.all([
      getCollection(SITE_JOBS).then(collection => collection.find({}).toArray()),
      listWorkerRuns(),
      listWorkerLocks()
    ]);
    // Aynı işin ayrıntılı kaydı varsa kilidi kullanılmaz.
    const jobs = new Map([...locks, ...runs, ...siteJobs].map(job => [job._id, job]));
    return [...jobs.values()]
      .filter(job => job.lastRunAt && now() - new Date(job.lastRunAt) < RETIRED_AFTER_MS)
      .map(toPublicJob)
      .sort((a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) || new Date(b.lastRunAt) - new Date(a.lastRunAt));
  }

  return { listJobs, trackJob };
}

module.exports = { createJobStatusService };
