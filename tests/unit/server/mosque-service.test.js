'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildProvinceQuery,
  createMosqueFinder,
  parseOverpassResponse
} = require('../../../src/server/integrations/overpass/mosque-finder');
const { createMosqueService, parsePlate } = require('../../../src/server/modules/tesbihat/mosque.service');
const { registerTesbihatRoutes } = require('../../../src/server/modules/tesbihat/tesbihat.routes');

function createResponse() {
  return {
    body: null,
    headers: {},
    statusCode: 200,
    json(body) { this.body = body; return this; },
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; }
  };
}

test('plaka kodu iki haneye tamamlanır, tanımsız il reddedilir', () => {
  assert.equal(parsePlate('34'), '34');
  assert.equal(parsePlate('6'), '06');
  assert.equal(parsePlate('81'), '81');
  assert.equal(parsePlate('82'), null);
  assert.equal(parsePlate('00'), null);
  assert.equal(parsePlate('3a'), null);
  assert.equal(parsePlate(undefined), null);
});

test('Overpass sorgusu ilin ISO 3166-2 alanındaki camileri ister', () => {
  const query = buildProvinceQuery('23');
  assert.match(query, /area\["ISO3166-2"="TR-23"\]/);
  assert.match(query, /\["amenity"="place_of_worship"\]\["religion"="muslim"\]/);
  assert.match(query, /out tags center/);
  assert.match(query, /node\["place"~"\^\(city\|town\|village/);
});

test('Overpass yanıtı sadeleşir; bina ve nokta olarak girilen aynı cami bir kez kalır', () => {
  const mosques = parseOverpassResponse({
    elements: [
      { type: 'node', id: 1, lat: 38.6748, lon: 39.2225, tags: { amenity: 'place_of_worship', name: 'İzzet Paşa Camii' } },
      { type: 'way', id: 2, center: { lat: 38.67482, lon: 39.22251 }, tags: { amenity: 'place_of_worship', name: 'İzzet Paşa Camii', 'addr:district': 'Merkez' } },
      { type: 'node', id: 3, lat: 38.7, lon: 39.3, tags: { amenity: 'place_of_worship' } },
      { type: 'node', id: 5, lat: 38.9, lon: 39.6, tags: { amenity: 'place_of_worship' } },
      { type: 'relation', id: 4, tags: { amenity: 'place_of_worship', name: 'Konumsuz' } },
      { type: 'node', id: 10, lat: 38.705, lon: 39.302, tags: { place: 'village', name: 'Yazıkonak' } },
      { type: 'node', id: 11, lat: 38.72, lon: 39.31, tags: { place: 'village', name: 'Uzak Köy' } }
    ]
  });
  // Adresi olmayan camiye 3 km içindeki en yakın yerleşimin adı yazılır; yakında yerleşim yoksa boş kalır.
  assert.deepEqual(mosques, [
    { id: 'w2', name: 'İzzet Paşa Camii', lat: 38.67482, lng: 39.22251, place: 'Merkez' },
    { id: 'n3', name: '', lat: 38.7, lng: 39.3, place: 'Yazıkonak' },
    { id: 'n5', name: '', lat: 38.9, lng: 39.6, place: '' }
  ]);
  assert.throws(() => parseOverpassResponse({}), /Geçersiz/);
  assert.throws(() => parseOverpassResponse({ elements: [], remark: 'runtime error: Query timed out in "query" at line 3' }), /timed out/);
});

test('cami bulucu bir sunucu yanıt vermezse sıradakini dener, hepsi başarısızsa 502 verir', async () => {
  const calls = [];
  const finder = createMosqueFinder({
    endpoints: ['https://a.example/api', 'https://b.example/api'],
    fetchImpl: async url => {
      calls.push(url);
      if (url.startsWith('https://a.')) return { ok: false, status: 429 };
      return { ok: true, json: async () => ({ elements: [{ type: 'node', id: 9, lat: 41, lon: 29, tags: { amenity: 'place_of_worship', name: 'Cami' } }] }) };
    }
  });
  const mosques = await finder('34');
  assert.equal(mosques.length, 1);
  assert.deepEqual(calls, ['https://a.example/api', 'https://b.example/api']);

  const failing = createMosqueFinder({ endpoints: ['https://a.example/api'], fetchImpl: async () => ({ ok: false, status: 504 }) });
  await assert.rejects(failing('34'), error => error.statusCode === 502);
  await assert.rejects(finder('istanbul'), /Geçersiz plaka/);
});

test('kayıtlı liste süresiz verilir; olmayan il bir kez Overpass\'tan alınıp yazılır', async () => {
  let clock = 0;
  let calls = 0;
  const stored = new Map([['06', { _id: '06', mosques: [{ id: 'w1', name: 'Kocatepe Camii', lat: 39.9, lng: 32.8, place: 'Çankaya' }], updatedAt: 5 }]]);
  const writes = [];
  const db = {
    collection(name) {
      assert.equal(name, 'province_mosques');
      return {
        findOne: async ({ _id }) => stored.get(_id) || null,
        replaceOne: async (filter, document) => { writes.push(document); stored.set(filter._id, document); }
      };
    }
  };
  const service = createMosqueService({
    getDb: () => db,
    now: () => clock,
    findProvinceMosques: async plate => {
      calls += 1;
      return [{ id: `n${plate}`, name: 'Cami', lat: 1, lng: 2, place: '' }];
    }
  });

  clock = 400 * 24 * 60 * 60 * 1000;
  const ankara = await service.listProvinceMosques('06');
  assert.equal(ankara.mosques[0].name, 'Kocatepe Camii');
  assert.equal(calls, 0);

  const [first, second] = await Promise.all([service.listProvinceMosques('23'), service.listProvinceMosques('23')]);
  assert.equal(calls, 1);
  assert.deepEqual(first.province, { plaka: '23', il: 'Elazığ' });
  assert.equal(second.mosques.length, 1);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].il, 'Elazığ');

  clock += 400 * 24 * 60 * 60 * 1000;
  await service.listProvinceMosques('23');
  assert.equal(calls, 1);
});

test('Overpass\'tan alınamayan il için hata kısa süre aynen döner', async () => {
  let clock = 0;
  let calls = 0;
  const service = createMosqueService({
    getDb: () => null,
    now: () => clock,
    findProvinceMosques: async () => {
      calls += 1;
      throw Object.assign(new Error('zaman aşımı'), { statusCode: 502 });
    }
  });
  await assert.rejects(service.listProvinceMosques('07'), error => error.statusCode === 502);
  await assert.rejects(service.listProvinceMosques('07'), error => error.statusCode === 502);
  assert.equal(calls, 1);
  clock += 61 * 1000;
  await assert.rejects(service.listProvinceMosques('07'));
  assert.equal(calls, 2);

  const unconfigured = createMosqueService({ getDb: () => null });
  await assert.rejects(unconfigured.listProvinceMosques('07'), error => error.statusCode === 503);
});

test('ilk sorgu uzun sürerse istek beklemeden pending döner, sorgu bitince liste gelir', async () => {
  let finish;
  const service = createMosqueService({
    getDb: () => null,
    findProvinceMosques: () => new Promise(resolve => { finish = resolve; })
  });
  const first = await service.listProvinceMosques('34', { waitMs: 5 });
  assert.deepEqual(first, { pending: true, province: { plaka: '34', il: 'İstanbul' } });
  finish([{ id: 'n1', name: 'Süleymaniye Camii', lat: 41.016, lng: 28.964, place: 'Fatih' }]);
  const ready = await service.listProvinceMosques('34', { waitMs: 5 });
  assert.equal(ready.mosques[0].name, 'Süleymaniye Camii');
});

test('/api/mosques plakayı doğrular, hazırlanan listeyi bekletir, hazır listeyi önbelleklenebilir verir', async () => {
  const routes = new Map();
  const app = { get(routePath, ...handlers) { routes.set(routePath, handlers.at(-1)); } };
  registerTesbihatRoutes(app, {
    listProvinceMosques: async plate => ({ province: { plaka: plate, il: 'Elazığ' }, updatedAt: 'x', mosques: [] }),
    locationLookupLimiter: (_req, _res, next) => next()
  });
  const handler = routes.get('/api/mosques');

  const invalid = createResponse();
  await handler({ query: { il: 'abc' } }, invalid);
  assert.equal(invalid.statusCode, 400);

  const pendingApp = { get(routePath, ...handlers) { routes.set(`pending:${routePath}`, handlers.at(-1)); } };
  registerTesbihatRoutes(pendingApp, {
    listProvinceMosques: async plate => ({ pending: true, province: { plaka: plate, il: 'İstanbul' } }),
    locationLookupLimiter: (_req, _res, next) => next()
  });
  const waiting = createResponse();
  await routes.get('pending:/api/mosques')({ query: { il: '34' } }, waiting);
  assert.equal(waiting.statusCode, 202);
  assert.equal(waiting.body.pending, true);
  assert.equal(waiting.headers['Cache-Control'], 'no-store');

  const ok = createResponse();
  await handler({ query: { il: '23' } }, ok);
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.body.province.il, 'Elazığ');
  assert.equal('mapsApiKey' in ok.body, false);
  assert.equal(ok.headers['Cache-Control'], 'public, max-age=86400');
});
