'use strict';

// Tesbihat › Araçlar › Camiler: bir ilin camileri OpenStreetMap'ten (Overpass API) alınır.
// Veri © OpenStreetMap katkıcıları (ODbL); istemci haritanın altında kaynağı gösterir.
// Kamu Overpass sunucuları yoğunken küçük bir il bile dakikayı bulabilir; liste il başına seyrek istendiği için beklenir.
const REQUEST_TIMEOUT_MS = 100 * 1000;
const USER_AGENT = 'RoTaKip/1.0 (mosque-lookup)';
// Biri yanıt vermezse (yoğunluk, 429) sıradaki sunucu denenir.
const ENDPOINTS = Object.freeze([
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter'
]);

// Camilerle birlikte ilin yerleşim noktaları (köy, mahalle…) da alınır: adres etiketi olmayan camiye en yakın
// yerleşimin adı yazılır (kırsalda camilerin çoğunun adı girilmemiştir).
const PLACE_TYPES = 'city|town|village|suburb|quarter|neighbourhood|hamlet';
const PLACE_RADIUS_M = 3000;

function buildProvinceQuery(plate) {
  return `[out:json][timeout:95];
area["ISO3166-2"="TR-${plate}"]->.il;
nwr["amenity"="place_of_worship"]["religion"="muslim"](area.il);
out tags center qt;
node["place"~"^(${PLACE_TYPES})$"]["name"](area.il);
out body qt;`;
}

function cleanText(value, maxLength = 120) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, maxLength) : '';
}

function roundCoordinate(value) {
  return Math.round(value * 1e6) / 1e6;
}

// Overpass öğesi → { id, name, lat, lng, place }. Konumu olmayan öğe atlanır.
function parseElement(element) {
  const lat = Number(element?.lat ?? element?.center?.lat);
  const lng = Number(element?.lon ?? element?.center?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const tags = element.tags || {};
  return {
    id: `${String(element.type || 'n').charAt(0)}${element.id}`,
    name: cleanText(tags['name:tr'] || tags.name || tags.official_name),
    lat: roundCoordinate(lat),
    lng: roundCoordinate(lng),
    place: cleanText(tags['addr:district'] || tags['addr:suburb'] || tags['addr:city'], 60)
  };
}

const SAME_NAME_RADIUS_M = 120;
const UNNAMED_RADIUS_M = 20;

// Kısa mesafelerde yeterli düz (eşdikdörtgen) yaklaşım.
function approximateDistanceMeters(a, b) {
  const meanLat = ((a.lat + b.lat) / 2) * Math.PI / 180;
  const dx = (b.lng - a.lng) * Math.cos(meanLat) * 111320;
  const dy = (b.lat - a.lat) * 110540;
  return Math.hypot(dx, dy);
}

// Aynı cami çoğu zaman hem bina (way) hem nokta (node) olarak girilir: aynı adlı ve ~120 m içindeki
// kayıtlardan biri, adsızlarda ~20 m içindekilerden biri tutulur (bina kaydı öncelikli).
function dedupeMosques(mosques) {
  const keptByName = new Map();
  const ordered = [...mosques].sort((a, b) => (a.id.charAt(0) === 'n') - (b.id.charAt(0) === 'n'));
  return ordered.filter(mosque => {
    const key = mosque.name.toLocaleLowerCase('tr-TR');
    const radius = key ? SAME_NAME_RADIUS_M : UNNAMED_RADIUS_M;
    const kept = keptByName.get(key) || [];
    if (kept.some(other => approximateDistanceMeters(other, mosque) < radius)) return false;
    kept.push(mosque);
    keptByName.set(key, kept);
    return true;
  });
}

function isMosqueElement(element) {
  return element?.tags?.amenity === 'place_of_worship';
}

function nearestPlaceName(mosque, places) {
  let best = null;
  let bestDistance = PLACE_RADIUS_M;
  for (const place of places) {
    if (Math.abs(place.lat - mosque.lat) > 0.03) continue;
    const distance = approximateDistanceMeters(place, mosque);
    if (distance < bestDistance) {
      best = place;
      bestDistance = distance;
    }
  }
  return best ? best.name : '';
}

function parseOverpassResponse(data) {
  if (!data || !Array.isArray(data.elements)) throw new Error('Geçersiz Overpass yanıtı');
  // Sorgu zaman aşımı / bellek sınırı HTTP 200 ile, `remark` alanında bildirilir; yarım liste kabul edilmez.
  if (typeof data.remark === 'string' && /error|timed out|out of memory/i.test(data.remark)) {
    throw new Error(`Overpass: ${data.remark.slice(0, 160)}`);
  }
  const places = data.elements
    .filter(element => !isMosqueElement(element) && element?.tags?.place)
    .map(parseElement)
    .filter(place => place?.name);
  return dedupeMosques(data.elements.filter(isMosqueElement).map(parseElement).filter(Boolean))
    .map(mosque => (mosque.place || !places.length ? mosque : { ...mosque, place: nearestPlaceName(mosque, places) }));
}

function createMosqueFinder({ fetchImpl = globalThis.fetch, endpoints = ENDPOINTS, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  return async function findProvinceMosques(plate) {
    if (!/^\d{2}$/.test(String(plate))) throw new Error('Geçersiz plaka');
    const body = new URLSearchParams({ data: buildProvinceQuery(plate) }).toString();
    let lastError = null;
    for (const endpoint of endpoints) {
      try {
        const response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            'User-Agent': USER_AGENT,
            Accept: 'application/json',
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          body,
          signal: AbortSignal.timeout(timeoutMs)
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return parseOverpassResponse(await response.json());
      } catch (error) {
        lastError = new Error(`${new URL(endpoint).hostname}: ${error.message}`);
      }
    }
    const error = new Error(lastError?.message || 'Cami servisine ulaşılamadı');
    error.statusCode = 502;
    throw error;
  };
}

module.exports = {
  buildProvinceQuery,
  createMosqueFinder,
  dedupeMosques,
  parseOverpassResponse
};
