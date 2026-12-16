'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// İstemci dosyası klasik betik olduğundan Node'da sahte bir `window` ile yüklenir.
function loadMath() {
  const source = fs.readFileSync(
    path.join(__dirname, '../../../src/client/features/tefekkur/tefekkur-kible-math.js'),
    'utf8'
  );
  const window = {};
  vm.runInNewContext(source, { window });
  return window.RoTaKipTefekkur.kibleMath;
}

const math = loadMath();
const near = (actual, expected, tolerance, label) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} ≉ ${expected} (±${tolerance})`);
};

test('kıble açısı ve Kâbe uzaklığı büyük daire üzerinden hesaplanır', () => {
  // Elazığ merkez: Diyanet/yaygın kıble uygulamalarında 178°, ~1.919 km.
  near(math.qiblaBearing(38.6743, 39.2232), 178.1, 0.2, 'Elazığ açı');
  near(math.kaabaDistanceKm(38.6743, 39.2232), 1919, 2, 'Elazığ uzaklık');
  near(math.qiblaBearing(41.0082, 28.9784), 151.6, 0.2, 'İstanbul açı');
  // Kuzey Amerika'dan kıble kuzeydoğuya düşer (düz haritadaki güneydoğu değil).
  near(math.qiblaBearing(40.7128, -74.006), 58.5, 0.3, 'New York açı');
  assert.equal(math.compassPoint(151.6), 'Güneydoğu');
  assert.equal(math.compassPoint(359), 'Kuzey');
});

test('WMM2025 manyetik sapması bilinen değerlerle uyuşur', () => {
  const date = new Date(Date.UTC(2026, 0, 1));
  near(math.magneticDeclination(41.0082, 28.9784, date), 6.1, 0.4, 'İstanbul');
  near(math.magneticDeclination(40.7128, -74.006, date), -12.5, 0.5, 'New York');
  near(math.magneticDeclination(-33.8688, 151.2093, date), 12.8, 0.5, 'Sidney');
  near(math.magneticDeclination(35.6762, 139.6503, date), -7.9, 0.5, 'Tokyo');
});

test('güneşin kıble yönünde olduğu an bulunur', () => {
  const latitude = 38.6743;
  const longitude = 39.2232;
  const qibla = math.qiblaBearing(latitude, longitude);
  // Gece yarısı İstanbul saatiyle (UTC+3); dayStart yerel gün başlangıcıdır, testte açıkça verilir.
  const events = math.sunAlignments(new Date(Date.UTC(2026, 11, 15, 21, 0)), latitude, longitude, qibla);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'sun');
  // 16 Aralık 2026 Elazığ: 12:11 (İstanbul saati) = 09:11 UTC.
  near(events[0].at.getTime(), Date.UTC(2026, 11, 16, 9, 11, 20), 90 * 1000, 'güneş anı');
  near(math.sunPosition(events[0].at, latitude, longitude).azimuth, qibla, 0.2, 'azimut');
});

test('cihaz açılarından üst kenar ve arka yüz yönü çıkarılır', () => {
  const flat = math.orientationHeadings(30, 0, 0);
  near(flat.top, 330, 1e-9, 'düz: üst kenar');
  near(flat.tilt, 0, 1e-9, 'düz: eğim');
  const upright = math.orientationHeadings(30, 90, 0);
  near(upright.back, 330, 1e-9, 'dik: arka yüz');
  near(upright.tilt, 90, 1e-9, 'dik: eğim');
  assert.equal(math.signedDelta(10, 350), 20);
  assert.equal(math.signedDelta(350, 10), -20);
});
