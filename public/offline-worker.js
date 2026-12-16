// RoTaKip Android uygulamasının internetsiz çalışma işçisi (Service Worker).
// Yalnızca uygulamada kaydedilir (src/client/shared/native-app.js); web sitesinde kayıtlı değildir.
// Amaç: Tesbihat ve Tefekkür sekmeleri internet yokken de açılsın, Kitaplık'ta makale kart listesi görünsün ve
// makaleler okunabilsin (tam metinler /api/articles/offline paketiyle, görselleri public/images/articles/
// klasöründen ilk açılıştan sonra arka planda iner; bir görsel inmediyse kartta /images/default-article.png
// çıkar, okuma sayfasında kapak gizlenir).
// Uygulama kabuğu (app-shell.html, public/app/*.js, paketler, parçalar, yazı tipleri) ve bu sekmelerin
// herkese açık verileri saklanır.
// Oturum gerektiren grup/okuma API'leri, POST istekleri ve diğer siteler hiç saklanmaz (doğrudan ağa gider).
'use strict';

// Önbelleğin yapısı değişirse sürüm artırılır; eski önbellek etkinleşmede silinir.
const CACHE_NAME = 'rotakip-offline-v1';
const CACHE_PREFIX = 'rotakip-offline-';
const SHELL_CACHE_KEY = '/__rotakip-app-shell';
const NAVIGATION_TIMEOUT_MS = 6000;

// app-shell.html'in sunulduğu sekme adresleri (src/server/modules/pages/page.routes.js).
const SHELL_PATH_PATTERN = /^\/(?:tesbihat|tefekkur|videolar|kitaplik|sayfam|gruplar|grup\/[^/]+)\/?$/i;

// public/app-shell.html içindeki modulepreload listesiyle aynı tutulur.
const APP_MODULES = [
  '/app/shell-router.js',
  '/app/route-config.js',
  '/app/connectivity.js',
  '/app/fragment-loader.js',
  '/app/asset-loader.js',
  '/app/group-context.js',
  '/app/navigation.js',
  '/app/scroll-manager.js'
];
const SHELL_FRAGMENTS = [
  '/fragments/footer.html',
  '/fragments/global-overlays.html',
  '/fragments/tesbihat.html',
  '/fragments/tefekkur.html',
  '/fragments/library.html'
];
// Sekmeler kabukla birlikte bu paketlere ihtiyaç duyar (public/app/route-config.js ROUTE_ASSETS + COMMON_SCRIPTS).
const OFFLINE_BUNDLES = [
  'shell.min.js', 'shell.min.css',
  'tesbihat.min.js', 'tesbihat.min.css',
  'tefekkur.min.js', 'tefekkur.min.css',
  'articles.min.js', 'articles.min.css'
];
const FONT_STYLESHEETS = [
  'https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@7.3.1/css/all.min.css',
  'https://fonts.googleapis.com/css2?family=Poppins:wght@300;400;500;600;700&display=swap'
];
const FONT_HOSTS = new Set(['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com']);

// Tefekkür bölümlerinin verisi (src/server/modules/inspiration/tefekkur.service.js kategorileri).
const TEFEKKUR_TEXT_CATEGORIES = ['ayet', 'hadis', 'dua', 'risale'];
const TEFEKKUR_IMAGE_CATEGORIES = ['risale'];
// articles.js loadPreview adresiyle aynı tutulur (PREVIEW_PER_CATEGORY = 4).
const ARTICLES_PREVIEW_URL = '/api/articles/preview?perCategory=4';
// Tam metni hazır tüm makaleler (~1 MB metin). Okuma sayfası (`/api/articles/<slug>`) ve kategori
// sayfaları (`/api/articles?category=`) internetsizken bu paketten yanıtlanır.
const ARTICLES_OFFLINE_URL = '/api/articles/offline';
const ARTICLE_DETAIL_PATTERN = /^\/api\/articles\/(?!(?:preview|search|offline)$)([a-z0-9-]{1,120})$/i;
const ARTICLE_LIST_MAX_LIMIT = 12;
const OFFLINE_DATA_URLS = [
  '/esmaulhusna.json',
  ARTICLES_PREVIEW_URL,
  ARTICLES_OFFLINE_URL,
  '/api/prayer-locations',
  ...TEFEKKUR_TEXT_CATEGORIES.map(category => `/api/tefekkur/texts/${category}`)
];
// Makale görselleri başka sitelerdedir ve saklanmaz; internetsizken kartlarda bu görsel çıkar (articles.js).
const ARTICLE_FALLBACK_IMAGE = '/images/default-article.png';
// Okuma sayfasının serif yazı tipi (articles.css `RoTaKip Reader`); internetsiz okurken de aynı görünsün.
const ARTICLE_READER_FONTS = ['latin-400', 'latin-ext-400', 'latin-700', 'latin-ext-700']
  .map(variant => `/fonts/share/lora-${variant}.woff2`);
// prayer-schedule.js ile aynı adres biçimi; ay boyu vakitler internetsiz de kullanılabilsin diye 31 gün istenir.
const prayerTimesUrl = locationId => `/api/prayer-times?locationId=${encodeURIComponent(locationId)}&days=31`;
// Tefekkür › İmsakiye ile aynı adres biçimi (tefekkur-imsakiye.js `loadMonth`): bu ayın tablosu internetsiz de açılsın.
const prayerMonthUrl = (locationId, month) => `/api/prayer-times?locationId=${encodeURIComponent(locationId)}&month=${month}`;

function istanbulMonthKey() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit' })
    .formatToParts(new Date())
    .map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}`;
}

// Ağdan her açılışta tazelenen, internet yoksa saklanan sürümü verilen adresler.
const NETWORK_FIRST_PATTERNS = [
  /^\/app\/[\w-]+\.js$/,
  /^\/fragments\/[\w-]+\.html$/,
  /^\/assets-manifest\.json$/,
  /^\/esmaulhusna\.json$/,
  /^\/api\/prayer-locations$/,
  /^\/api\/prayer-times$/,
  /^\/api\/tefekkur\/(?:texts|images)\/[\w-]+$/,
  // Makale önizlemesi. Kategori sayfaları ve makale metinleri ayrıca ele alınır; arama internet ister.
  /^\/api\/articles\/preview$/
];
// İçeriği değişmeyen görseller önce saklanan sürümden verilir.
const CACHE_FIRST_PATTERNS = [
  /^\/quotes\//,
  /^\/images\//,
  // Paylaşım görseli yazı tipleri (fonts/share) ve Arapça yazı tipi; kullanıldıkça saklanır.
  /^\/fonts\//
];

self.addEventListener('install', event => {
  self.skipWaiting();
  // Kurulum, ilk açılıştaki yüklemeyle yarışmasın diye yalnızca kabuğu saklar; içerik `warm` mesajıyla iner.
  event.waitUntil(cacheShell().catch(error => console.warn('Uygulama kabuğu saklanamadı:', error)));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    try {
      const names = await caches.keys();
      await Promise.all(names
        .filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
        .map(name => caches.delete(name)));
    } catch (error) {
      console.warn('Eski önbellek silinemedi:', error);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data?.type !== 'warm-offline-content') return;
  event.waitUntil(warmOfflineContent(event.data).catch(error => {
    console.warn('İnternetsiz içerik indirilemedi:', error);
  }));
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    if (request.mode === 'navigate') {
      if (url.pathname === '/') {
        event.respondWith(fetch(request).catch(() => Response.redirect('/tesbihat', 302)));
        return;
      }
      if (SHELL_PATH_PATTERN.test(url.pathname)) event.respondWith(handleShellNavigation(request));
      return;
    }
    if (url.searchParams.has('v') && /\.min\.(?:js|css)$/.test(url.pathname)) {
      event.respondWith(handleVersionedAsset(request));
      return;
    }
    const articleDetail = url.pathname.match(ARTICLE_DETAIL_PATTERN);
    if (articleDetail) {
      event.respondWith(handleArticleDetail(request, articleDetail[1].toLowerCase()));
      return;
    }
    if (url.pathname === '/api/articles') {
      event.respondWith(handleArticleList(request, url));
      return;
    }
    if (NETWORK_FIRST_PATTERNS.some(pattern => pattern.test(url.pathname))) {
      event.respondWith(networkFirst(request));
      return;
    }
    if (CACHE_FIRST_PATTERNS.some(pattern => pattern.test(url.pathname))) {
      event.respondWith(cacheFirst(request));
    }
    return;
  }

  if (FONT_HOSTS.has(url.hostname)) event.respondWith(cacheFirst(request));
});

function isCacheable(response) {
  // Yazı tipi CSS'i sayfadan `no-cors` ile istendiğinde yanıt opak (status 0) gelir; o da saklanır.
  return Boolean(response) && (response.ok || response.type === 'opaque') && !response.redirected;
}

// Önbelleğe yazılamaması (depolama dolu, tarayıcı hatası) hiçbir zaman isteği bozmaz; yanıt yine sayfaya gider.
async function putInCache(key, response) {
  if (!isCacheable(response)) return;
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(key, response);
  } catch (error) {
    console.warn('Önbelleğe yazılamadı:', error);
  }
}

async function matchCache(key) {
  try {
    return await caches.match(key);
  } catch (error) {
    console.warn('Önbellek okunamadı:', error);
    return undefined;
  }
}

async function handleShellNavigation(request) {
  // Kabuk her açılışta ağdan alınır (yeni sürümler hemen gelir). İnternet yoksa ya da sunucu çok
  // geç kalırsa saklanan kabuk verilir; sekme adresi kabuğun içindeki yönlendirici tarafından çözülür.
  const network = fetch(request).then(async response => {
    if (response.ok && !response.redirected) await putInCache(SHELL_CACHE_KEY, response.clone());
    return response;
  });
  // Saklanan kabuk verildikten sonra ağ isteği başarısız olursa yakalanmamış hata kalmasın.
  network.catch(() => {});
  const cached = matchCache(SHELL_CACHE_KEY);
  try {
    return await withTimeout(network, NAVIGATION_TIMEOUT_MS, async () => (await cached) || network);
  } catch (error) {
    const fallback = await cached;
    if (fallback) return fallback;
    throw error;
  }
}

function withTimeout(promise, timeoutMs, onTimeout) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      Promise.resolve(onTimeout()).then(resolve, reject);
    }, timeoutMs);
    promise.then(value => {
      clearTimeout(timer);
      resolve(value);
    }, error => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

async function networkFirst(request) {
  try {
    const response = await fetch(request);
    if (response.ok) await putInCache(request, response.clone());
    return response;
  } catch (error) {
    const cached = await matchCache(request);
    if (cached) return cached;
    throw error;
  }
}

async function cacheFirst(request) {
  const cached = await matchCache(request);
  if (cached) return cached;
  const response = await fetch(request);
  await putInCache(request, response.clone());
  return response;
}

// `?v=<hash>` taşıyan paketlerin içeriği hiç değişmez. Yeni sürüm saklanınca aynı dosyanın eski sürümleri silinir.
async function handleVersionedAsset(request) {
  const cached = await matchCache(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await storeVersionedAsset(request.url, response.clone());
  return response;
}

async function storeVersionedAsset(url, response) {
  if (!isCacheable(response)) return;
  try {
    const cache = await caches.open(CACHE_NAME);
    const target = new URL(url, self.location.origin);
    const keys = await cache.keys();
    await Promise.all(keys
      .filter(key => {
        const keyUrl = new URL(key.url);
        return keyUrl.origin === target.origin && keyUrl.pathname === target.pathname && keyUrl.search !== target.search;
      })
      .map(key => cache.delete(key)));
    await cache.put(target.href, response);
  } catch (error) {
    console.warn('Önbelleğe yazılamadı:', error);
  }
}

async function cacheIfMissing(url, init) {
  if (await matchCache(url)) return;
  const response = await fetch(url, init);
  if (/\.min\.(?:js|css)\?v=/.test(url)) await storeVersionedAsset(url, response);
  else await putInCache(url, response);
}

async function refresh(url) {
  const response = await fetch(url, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`${url} alınamadı (${response.status})`);
  await putInCache(url, response.clone());
  return response;
}

async function settleAll(tasks) {
  const results = await Promise.allSettled(tasks);
  results
    .filter(result => result.status === 'rejected')
    .forEach(result => console.warn('İnternetsiz içerik:', result.reason));
}

// Az sayıda isteği aynı anda çalıştırır; 150 görsel bağlantıyı tıkamasın.
async function runLimited(items, limit, worker) {
  const queue = [...items];
  const runners = Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) {
      const item = queue.shift();
      try {
        await worker(item);
      } catch (error) {
        console.warn('İnternetsiz içerik:', error);
      }
    }
  });
  await Promise.all(runners);
}

async function cacheShell() {
  const manifestResponse = await refresh('/assets-manifest.json');
  const manifest = await manifestResponse.json();
  const bundleUrls = OFFLINE_BUNDLES
    .map(fileName => manifest[fileName])
    .filter(Boolean)
    .map(path => `/${path.replace(/^\//, '')}`);

  await settleAll([
    refresh('/tesbihat').then(response => putInCache(SHELL_CACHE_KEY, response)),
    ...APP_MODULES.map(refresh),
    ...SHELL_FRAGMENTS.map(refresh),
    ...bundleUrls.map(url => cacheIfMissing(url))
  ]);
}

// Yazı tipi CSS'i ve içindeki woff2 dosyaları saklanır; simgeler ve Poppins internetsiz de görünür.
async function cacheFonts() {
  await runLimited(FONT_STYLESHEETS, 2, async stylesheetUrl => {
    let css = '';
    const cached = await matchCache(stylesheetUrl);
    if (cached && cached.type !== 'opaque') {
      css = await cached.text();
    } else {
      const response = await fetch(stylesheetUrl, { mode: 'cors', credentials: 'omit' });
      if (!response.ok) throw new Error(`${stylesheetUrl} alınamadı (${response.status})`);
      css = await response.clone().text();
      await putInCache(stylesheetUrl, response);
    }
    const fontUrls = [...css.matchAll(/url\(\s*['"]?([^'")]+\.woff2[^'")]*)['"]?\s*\)/g)]
      .map(match => new URL(match[1], stylesheetUrl).href);
    await runLimited([...new Set(fontUrls)], 4, url => cacheIfMissing(url, { mode: 'cors', credentials: 'omit' }));
  });
}

async function cacheTefekkurImages() {
  await runLimited(TEFEKKUR_IMAGE_CATEGORIES, 1, async category => {
    const response = await refresh(`/api/tefekkur/images/${category}`);
    const data = await response.json();
    const imageUrls = (Array.isArray(data.items) ? data.items : [])
      .map(item => item?.url)
      .filter(url => typeof url === 'string' && url.startsWith('/'));
    await runLimited(imageUrls, 4, url => cacheIfMissing(url));
  });
}

// ---------- Kitaplık (makaleler) ----------

// Makale paketindeki her makalenin kendi sunucumuzdaki görseli (public/images/articles/<slug>.webp) saklanır.
async function cacheArticleImages() {
  const articles = await readOfflineArticles();
  const urls = [...new Set(articles
    .map(article => article?.image_url)
    .filter(url => typeof url === 'string' && /^\/images\/articles\/[\w-]+\.webp$/.test(url)))];
  await runLimited(urls, 3, url => cacheIfMissing(url));
}

function jsonResponse(body) {
  return new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
}

// İndirilen makale paketi işçi açık kaldıkça bellekte tutulur; paket tazelenince yeniden okunur.
let offlineArticlesPromise = null;

function readOfflineArticles() {
  if (!offlineArticlesPromise) {
    offlineArticlesPromise = (async () => {
      const cached = await matchCache(ARTICLES_OFFLINE_URL);
      if (!cached) return [];
      const data = await cached.json();
      return Array.isArray(data?.articles) ? data.articles : [];
    })().catch(error => {
      console.warn('İnternetsiz makale paketi okunamadı:', error);
      return [];
    });
    // Paket henüz inmediyse sonraki istek yeniden bakar.
    offlineArticlesPromise.then(articles => {
      if (!articles.length) offlineArticlesPromise = null;
    });
  }
  return offlineArticlesPromise;
}

// Okuma sayfası: önce ağ (açılan makale ayrıca saklanır); internet yoksa saklanan yanıt ya da paket.
async function handleArticleDetail(request, key) {
  try {
    const response = await fetch(request);
    if (response.ok) await putInCache(request, response.clone());
    return response;
  } catch (error) {
    const cached = await matchCache(request);
    if (cached) return cached;
    const articles = await readOfflineArticles();
    const article = articles.find(item => item?.slug === key || String(item?.id || '').toLowerCase() === key);
    if (article) return jsonResponse({ success: true, article });
    throw error;
  }
}

function clampInteger(value, fallback, min, max) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}

// Kategori sayfası: önce ağ; internet yoksa saklanan sayfa, o da yoksa paketten aynı biçimde bir sayfa.
// Makale kategorileri sunucuda Türkçe gösterilir; eski internetsiz paketteki İngilizce adlar da eşleşsin.
const ARTICLE_CATEGORY_RENAMES = { 'Think It': 'Düşün', 'Use It': 'Anla' };

function canonicalArticleCategory(name) {
  return Object.hasOwn(ARTICLE_CATEGORY_RENAMES, name) ? ARTICLE_CATEGORY_RENAMES[name] : name;
}

async function handleArticleList(request, url) {
  try {
    const response = await fetch(request);
    if (response.ok) await putInCache(request, response.clone());
    return response;
  } catch (error) {
    const cached = await matchCache(request);
    if (cached) return cached;
    const category = canonicalArticleCategory(url.searchParams.get('category'));
    const all = (await readOfflineArticles())
      .filter(article => canonicalArticleCategory(article?.category) === category)
      .map(article => ({ ...article, category }));
    if (!category || !all.length) throw error;
    const offset = clampInteger(url.searchParams.get('offset'), 0, 0, 100000);
    const limit = clampInteger(url.searchParams.get('limit'), 6, 1, ARTICLE_LIST_MAX_LIMIT);
    // Kart listesinde tam metin taşınmaz (sunucunun liste yanıtıyla aynı alanlar).
    const articles = all.slice(offset, offset + limit).map(({ content: _content, ...article }) => article);
    return jsonResponse({ success: true, articles, total: all.length, hasMore: offset + articles.length < all.length });
  }
}

async function warmOfflineContent({ prayerLocationId } = {}) {
  const locationId = Number.parseInt(prayerLocationId, 10);
  await cacheShell();
  await settleAll([
    ...OFFLINE_DATA_URLS.map(refresh),
    cacheIfMissing(ARTICLE_FALLBACK_IMAGE),
    ...ARTICLE_READER_FONTS.map(url => cacheIfMissing(url)),
    Number.isInteger(locationId) && locationId > 0 ? refresh(prayerTimesUrl(locationId)) : null,
    Number.isInteger(locationId) && locationId > 0 ? refresh(prayerMonthUrl(locationId, istanbulMonthKey())) : null,
    cacheFonts()
  ].filter(Boolean));
  // Yeni makale paketi bir sonraki internetsiz istekte okunur.
  offlineArticlesPromise = null;
  // Görseller en sona bırakılır: en büyük indirmeler bunlardır (Tefekkür ~6 MB, makaleler ~34 MB) ve
  // yalnızca bir kez iner; inenler atlanır, yarıda kalan indirme bir sonraki tazelemede kaldığı yerden sürer.
  await cacheTefekkurImages();
  await cacheArticleImages();
}
