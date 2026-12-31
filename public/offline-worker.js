// RoTaKip Android uygulamasının internetsiz çalışma işçisi (Service Worker).
// Yalnızca uygulamada kaydedilir (src/client/shared/native-app.js); web sitesinde kayıtlı değildir.
// Amaç: Tesbihat ve Tefekkür sekmeleri internet yokken de açılsın, Kitaplık'ta makale kart listesi görünsün ve
// kullanıcı Kitaplık'tan indirdiği kitap ve makale koleksiyonlarını internet olmadan okuyabilsin.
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
// Tam metni hazır tüm makaleler (~1 MB metin). Okuma sayfası (`/api/articles/<slug>`) ve kategori
// sayfaları (`/api/articles?category=`) internetsizken bu paketten yanıtlanır.
const ARTICLES_OFFLINE_URL = '/api/articles/offline';
const ARTICLES_CACHE_NAME = 'rotakip-articles-v1';
const ARTICLE_DOWNLOAD_SIZE_HEADER = 'X-RotaKip-Download-Size';
const ARTICLE_DETAIL_PATTERN = /^\/api\/articles\/(?!(?:preview|search|offline|daily)$)([a-z0-9-]{1,120})$/i;
const ARTICLE_DAILY_URL = '/api/articles/daily';
const ARTICLE_LIST_MAX_LIMIT = 12;
const OFFLINE_DATA_URLS = [
  '/esmaulhusna.json',
  '/asri-serifler.json',
  '/api/prayer-locations',
  ...TEFEKKUR_TEXT_CATEGORIES.map(category => `/api/tefekkur/texts/${category}`)
];
// Kapağı bulunamayan makale kartlarında kullanılır (articles.js).
const ARTICLE_FALLBACK_IMAGE = '/images/default-article.png';
// Okuma sayfasının serif yazı tipi (articles.css `RoTaKip Reader`); internetsiz okurken de aynı görünsün.
const ARTICLE_READER_FONTS = ['latin-400', 'latin-ext-400', 'latin-700', 'latin-ext-700']
  .map(variant => `/fonts/share/lora-${variant}.woff2`);
// Arapça metinlerin mushaf hattı (Aşr-ı Şerifler, Tesbihat, Tefekkür, Kitaplık); hiç açılmamış sayfada da hazır olsun.
const ARABIC_FONT = '/fonts/uthman-taha-naskh-regular.ttf';
// Zikirmatik'in sayım ve tur sesleri (tesbihat-zikirmatik.js SOUND_URLS).
const ZIKIR_SOUNDS = ['/sounds/zikir-click.mp3', '/sounds/zikir-period.mp3'];
// prayer-schedule.js ile aynı adres biçimi; ay boyu vakitler internetsiz de kullanılabilsin diye 31 gün istenir.
const prayerTimesUrl = locationId => `/api/prayer-times?locationId=${encodeURIComponent(locationId)}&days=31`;
// Tesbihat › İmsakiye ile aynı adres biçimi (tesbihat-imsakiye.js `loadMonth`): bu ayın tablosu internetsiz de açılsın.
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
  /^\/asri-serifler\.json$/,
  /^\/api\/prayer-locations$/,
  /^\/api\/prayer-times$/,
  /^\/api\/tefekkur\/(?:texts|images)\/[\w-]+$/,
  // Kitap listesi. Kitap künyesi ve bölümleri ayrıca ele alınır (BOOK_API_PATTERN).
  /^\/api\/books$/
];

// ---------- Kitaplık (kitaplar) ayarları ----------
// İndirilen kitaplar ayrı önbellekte durur: işçi sürümü değişince (CACHE_NAME) silinmez, yalnız kullanıcı
// kaldırınca ya da kitap yeni sürümle yeniden inince değişir.
const BOOKS_CACHE_NAME = 'rotakip-books-v1';
const BOOKS_INDEX_KEY = '/__rotakip-books/index';
const RISALE_GLOSSARY_URL = '/api/books/glossary/risale';
const bookPackageKey = base => `/__rotakip-books/package/${base}`;
// Kitap künyesi, bölümleri ve ayet tefsiri indirilmiş paketten okunabilir. Paket adresi yakalanmaz.
// `/api/books/search` (kitaplarda arama) her zaman ağdan gelir; saklanmaz.
const BOOK_API_PATTERN = /^\/api\/books\/(?!search$)([a-z0-9-]{1,80})(?:\/(sections|tafsir\/(\d+)\/(\d+)))?$/;
// src/server/modules/books/book.service.js MAX_SECTIONS_PER_REQUEST ile aynı.
const BOOK_MAX_SECTIONS = 20;
// Kullanıcı indirmeden de cihazda tutulan kitaplar: Tesbihat sekmesinin vakit kutuları, bildirimler ve kısayol
// Kitaplık'taki Tesbihat kitabını açar (tesbihat-utils.js), internetsiz de açılabilsin. Açılıştaki tazelemede
// eksikse iner; koleksiyon kaldırılınca silinmez (books.js `collectionDownloadStatus` de saymaz).
const AUTO_DOWNLOADED_BOOKS = ['tesbihat'];
// İçeriği değişmeyen görseller önce saklanan sürümden verilir.
const CACHE_FIRST_PATTERNS = [
  /^\/quotes\//,
  /^\/images\//,
  /^\/sounds\//,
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
  const type = event.data?.type;
  if (type === 'warm-offline-content') {
    event.waitUntil(warmOfflineContent(event.data).catch(error => {
      console.warn('İnternetsiz içerik indirilemedi:', error);
    }));
    return;
  }
  // Kitaplık indirmeleri (src/client/shared/book-downloads.js); yanıt mesaj kanalından döner.
  if (typeof type === 'string' && type.startsWith('book-')) {
    event.waitUntil(handleBookMessage(event.data, event.ports?.[0]));
  }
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
    if (url.pathname === '/api/articles/preview') {
      event.respondWith(handleArticlePreview(request, url));
      return;
    }
    if (url.pathname === ARTICLE_DAILY_URL) {
      event.respondWith(handleDailyArticle(request));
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
    if (url.pathname === RISALE_GLOSSARY_URL) {
      event.respondWith(readRisaleGlossary());
      return;
    }
    const bookApi = url.pathname.match(BOOK_API_PATTERN);
    if (bookApi) {
      event.respondWith(handleBookApi(request, url, bookApi));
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

function articleImageUrls(articles) {
  return [...new Set(articles
    .map(article => article?.image_url)
    .filter(url => typeof url === 'string' && /^\/images\/articles\/[\w-]+\.webp$/.test(url)))];
}

async function readArticleDownload() {
  const cached = await matchArticlePackage();
  return cached ? { bytes: Number(cached.headers.get(ARTICLE_DOWNLOAD_SIZE_HEADER)) || 0 } : null;
}

async function matchArticlePackage() {
  const cache = await caches.open(ARTICLES_CACHE_NAME);
  return (await cache.match(ARTICLES_OFFLINE_URL)) || matchCache(ARTICLES_OFFLINE_URL);
}

async function downloadArticles(onProgress) {
  const response = await fetch(ARTICLES_OFFLINE_URL, { cache: 'no-cache' });
  if (!response.ok) throw new Error('Makale paketi alınamadı');
  const text = await response.text();
  const data = JSON.parse(text);
  if (!data?.success || !Array.isArray(data.articles)) throw new Error('Makale paketi okunamadı');

  const cache = await caches.open(ARTICLES_CACHE_NAME);
  const urls = articleImageUrls(data.articles);
  let bytes = new TextEncoder().encode(text).length;
  let completed = 1;
  const total = urls.length + 1;
  onProgress(completed, total);
  await runLimited(urls, 3, async url => {
    const cached = await cache.match(url);
    const image = cached || await matchCache(url) || await fetch(url);
    if (image.ok) {
      const size = (await image.clone().blob()).size;
      if (!cached) await cache.put(url, image);
      bytes += size;
    } else if (image.status !== 404 && image.status !== 410) {
      throw new Error('Makale görseli alınamadı');
    }
    onProgress(++completed, total);
  });
  if (completed < total) throw new Error('Makale görselleri indirilemedi');

  await cache.put(ARTICLES_OFFLINE_URL, new Response(text, {
    headers: { 'Content-Type': 'application/json; charset=utf-8', [ARTICLE_DOWNLOAD_SIZE_HEADER]: String(bytes) }
  }));
  offlineArticlesPromise = null;
}

async function removeArticles() {
  // Önceki sürümlerin otomatik indirdiği paket genel önbellekte bulunabilir.
  const cache = await caches.open(CACHE_NAME);
  const legacy = await cache.match(ARTICLES_OFFLINE_URL);
  if (legacy) {
    const data = await legacy.json().catch(() => null);
    const urls = articleImageUrls(Array.isArray(data?.articles) ? data.articles : []);
    await Promise.all(urls.map(url => cache.delete(url)));
    await cache.delete(ARTICLES_OFFLINE_URL);
  }
  await caches.delete(ARTICLES_CACHE_NAME);
  offlineArticlesPromise = null;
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
    const pending = (async () => {
      const cached = await matchArticlePackage();
      if (!cached) return [];
      const data = await cached.json();
      return Array.isArray(data?.articles) ? data.articles : [];
    })().catch(error => {
      console.warn('İnternetsiz makale paketi okunamadı:', error);
      return [];
    });
    // Paket henüz inmediyse sonraki istek yeniden bakar.
    offlineArticlesPromise = pending;
    pending.then(articles => {
      if (!articles.length && offlineArticlesPromise === pending) offlineArticlesPromise = null;
    });
  }
  return offlineArticlesPromise;
}

// Okuma sayfası: önce ağ (açılan makale ayrıca saklanır), sonra indirilen paket ve saklanan tekil yanıt.
async function handleArticleDetail(request, key) {
  try {
    const response = await fetch(request);
    if (response.ok) await putInCache(request, response.clone());
    return response;
  } catch (error) {
    const articles = await readOfflineArticles();
    const article = articles.find(item => item?.slug === key || String(item?.id || '').toLowerCase() === key);
    if (article) return jsonResponse({ success: true, article });
    const cached = await matchCache(request);
    if (cached) return cached;
    throw error;
  }
}

// src/server/modules/content/article.service.js dailyArticleIndex ile aynı hesap (gün Türkiye saatiyle değişir).
function dailyArticleIndex(total, day) {
  const divisor = (a, b) => (b ? divisor(b, a % b) : a);
  let step = Math.max(1, Math.round(total * 0.618));
  while (divisor(step, total) !== 1) step += 1;
  return (day * step) % total;
}

// Günün makalesi: önce ağ; internet yoksa kullanıcının indirdiği makalelerden bugünkü, indirilmemişse son açılan günün makalesi.
async function handleDailyArticle(request) {
  try {
    const response = await fetch(request);
    if (response.ok) await putInCache(request, response.clone());
    return response;
  } catch (error) {
    const articles = await readOfflineArticles();
    if (articles.length) {
      const day = Math.floor((Date.now() + 3 * 60 * 60 * 1000) / (24 * 60 * 60 * 1000));
      return jsonResponse({ success: true, article: articles[dailyArticleIndex(articles.length, day)] });
    }
    const cached = await matchCache(request);
    if (cached) return cached;
    throw error;
  }
}

function clampInteger(value, fallback, min, max) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}

// Makale kategorileri sunucuda Türkçe gösterilir; eski internetsiz paketteki İngilizce adlar da eşleşsin.
const ARTICLE_CATEGORY_RENAMES = { 'Think It': 'Düşün', 'Use It': 'Anla' };

function canonicalArticleCategory(name) {
  return Object.hasOwn(ARTICLE_CATEGORY_RENAMES, name) ? ARTICLE_CATEGORY_RENAMES[name] : name;
}

function articleSummary({ content: _content, ...article }) {
  return article;
}

async function handleArticlePreview(request, url) {
  try {
    const response = await fetch(request);
    if (response.ok) await putInCache(request, response.clone());
    return response;
  } catch (error) {
    const articles = await readOfflineArticles();
    if (!articles.length) {
      const cached = await matchCache(request);
      if (cached) return cached;
      throw error;
    }
    const limit = clampInteger(url.searchParams.get('perCategory'), 4, 1, 8);
    const categories = new Map();
    for (const article of articles) {
      const category = canonicalArticleCategory(article.category);
      if (!categories.has(category)) categories.set(category, { category, articles: [], total: 0 });
      const entry = categories.get(category);
      entry.total += 1;
      if (entry.articles.length < limit) entry.articles.push({ ...articleSummary(article), category });
    }
    return jsonResponse({ success: true, categories: [...categories.values()] });
  }
}

// Kategori sayfası: önce ağ, sonra indirilen paketten üretilen sayfa ve saklanan tekil yanıt.
async function handleArticleList(request, url) {
  try {
    const response = await fetch(request);
    if (response.ok) await putInCache(request, response.clone());
    return response;
  } catch (error) {
    const category = canonicalArticleCategory(url.searchParams.get('category'));
    const all = (await readOfflineArticles())
      .filter(article => canonicalArticleCategory(article?.category) === category)
      .map(article => ({ ...article, category }));
    if (!category || !all.length) {
      const cached = await matchCache(request);
      if (cached) return cached;
      throw error;
    }
    const offset = clampInteger(url.searchParams.get('offset'), 0, 0, 100000);
    const limit = clampInteger(url.searchParams.get('limit'), 6, 1, ARTICLE_LIST_MAX_LIMIT);
    // Kart listesinde tam metin taşınmaz (sunucunun liste yanıtıyla aynı alanlar).
    const articles = all.slice(offset, offset + limit).map(articleSummary);
    return jsonResponse({ success: true, articles, total: all.length, hasMore: offset + articles.length < all.length });
  }
}

// ---------- Kitaplık (kitaplar) ----------
// Kullanıcı bir kitabı ya da koleksiyonu indirince (book-downloads.js) her kitabın tam paketi
// (`/api/books/<slug>/package`: tüm sure/sayfalar + aynı bölümleri paylaşan kitapların künyeleri)
// BOOKS_CACHE_NAME'e yazılır. İndirilmiş kitabın künye ve bölüm istekleri bundan sonra internet olsa da
// paketten yanıtlanır (anında, internetsiz). İndirilmemiş kitaplar ağdan gelir; açılan sayfalar
// networkFirst ile saklanır. Uygulama açılışındaki tazelemede (warmOfflineContent) sürümü değişen
// paketler yeniden iner. Dizin: { books: { <slug>: { base, title, contentVersion, downloadedAt, bytes } } }.

async function openBooksCache() {
  return caches.open(BOOKS_CACHE_NAME);
}

// Kitap başına kopyalanmaz. Yeni bir paket doğrulanmadan çalışan sürümü değiştirme.
function validGlossaryEntry(item) {
  return typeof item?.word === 'string' && item.word
    && typeof item.definition === 'string' && item.definition
    && (item.script === undefined || typeof item.script === 'string')
    && (item.aliases === undefined || (Array.isArray(item.aliases) && item.aliases.every(alias => typeof alias === 'string')));
}

let glossaryDownload;
function downloadRisaleGlossary() {
  if (!glossaryDownload) {
    glossaryDownload = (async () => {
      const response = await fetch(RISALE_GLOSSARY_URL, { cache: 'no-cache' });
      if (!isCacheable(response)) throw new Error('Risale-i Nur lügati indirilemedi.');
      const data = await response.json();
      if (!data?.success || !data.contentVersion || !Array.isArray(data.entries) || !data.entries.length
          || !data.entries.every(validGlossaryEntry)) {
        throw new Error('Risale-i Nur lügat paketi bozuk.');
      }
      const cache = await openBooksCache();
      await cache.put(RISALE_GLOSSARY_URL, jsonResponse(data));
      return data;
    })().finally(() => { glossaryDownload = null; });
  }
  return glossaryDownload;
}

async function readRisaleGlossary() {
  const cache = await openBooksCache();
  return (await cache.match(RISALE_GLOSSARY_URL)) || jsonResponse(await downloadRisaleGlossary());
}

async function readBooksIndex() {
  try {
    const cache = await openBooksCache();
    const response = await cache.match(BOOKS_INDEX_KEY);
    const data = response ? await response.json() : null;
    return data && typeof data.books === 'object' && data.books ? data : { books: {} };
  } catch (error) {
    console.warn('İndirilen kitapların listesi okunamadı:', error);
    return { books: {} };
  }
}

async function writeBooksIndex(index) {
  const cache = await openBooksCache();
  await cache.put(BOOKS_INDEX_KEY, jsonResponse(index));
}

// Okunan paketler işçi açık kaldıkça bellekte tutulur (en çok iki kitap; her biri birkaç MB).
const bookPackageMemo = new Map();

function readBookPackage(base) {
  if (!bookPackageMemo.has(base)) {
    const promise = (async () => {
      const cache = await openBooksCache();
      const response = await cache.match(bookPackageKey(base));
      if (!response) return null;
      const data = await response.json();
      return {
        contentVersion: data.contentVersion,
        books: new Map((data.books || []).map(book => [book.slug, book])),
        sections: new Map((data.sections || []).map(section => [section.index, section]))
      };
    })().catch(error => {
      console.warn('İndirilen kitap okunamadı:', error);
      return null;
    });
    bookPackageMemo.set(base, promise);
    promise.then(value => {
      if (!value) bookPackageMemo.delete(base);
    });
    while (bookPackageMemo.size > 2) bookPackageMemo.delete(bookPackageMemo.keys().next().value);
  }
  return bookPackageMemo.get(base);
}

// Sunucudaki book.service.js normalizePositiveInt ile aynı kurallar.
function bookQueryInt(value, fallback) {
  if (value === null || value === '') return fallback;
  const number = Number(value);
  return Number.isInteger(number) && number > 0 && number < 1e6 ? number : null;
}

// Paketten `/api/books/<slug>/sections` yanıtı (sunucudaki getSections ile aynı biçim). Olmazsa null.
function packageSectionsBody(bookPackage, slug, searchParams) {
  const book = bookPackage.books.get(slug);
  if (!book) return null;
  const first = book.unit === 'sayfa' ? book.firstPage : 1;
  const last = book.unit === 'sayfa' ? book.lastPage : book.sectionCount;
  const start = bookQueryInt(searchParams.get('from'), first);
  const size = bookQueryInt(searchParams.get('count'), 1);
  if (start === null || size === null || start < first || start > last) return null;
  const end = Math.min(start + Math.min(size, BOOK_MAX_SECTIONS) - 1, last);
  const sections = [];
  for (let index = start; index <= end; index++) {
    const section = bookPackage.sections.get(index);
    if (section) {
      const content = { ...section };
      delete content.tafsir;
      sections.push(content);
    }
  }
  return {
    success: true,
    book: slug,
    contentVersion: bookPackage.contentVersion,
    from: start,
    to: end,
    previous: start > first ? start - 1 : null,
    next: end < last ? end + 1 : null,
    sections
  };
}

async function handleBookApi(request, url, [, slug, resource, sure, ayah]) {
  const entry = (await readBooksIndex()).books[slug];
  if (entry) {
    const bookPackage = await readBookPackage(entry.base);
    if (bookPackage?.books.has(slug)) {
      if (!resource) {
        return jsonResponse({ success: true, book: bookPackage.books.get(slug) });
      }
      if (resource === 'sections') {
        const body = packageSectionsBody(bookPackage, slug, url.searchParams);
        if (body) return jsonResponse(body);
      } else {
        const tafsir = bookPackage.sections.get(Number(sure))?.tafsir
          ?.find(item => item.from <= Number(ayah) && item.to >= Number(ayah));
        if (tafsir) return jsonResponse({ success: true, tafsir });
      }
    }
  }
  return networkFirst(request);
}

// Gövdeyi parça parça okur ve ilerlemeyi bildirir (`total`: sunucunun X-Package-Size başlığı).
async function readTextWithProgress(response, total, onProgress) {
  if (!response.body || typeof response.body.getReader !== 'function') return response.text();
  const reader = response.body.getReader();
  const chunks = [];
  let loaded = 0;
  let lastReport = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    const now = Date.now();
    if (now - lastReport > 150) {
      lastReport = now;
      onProgress(loaded, total);
    }
  }
  onProgress(loaded, total || loaded);
  const bytes = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

// Aynı paketin aynı anda iki kez inmesi önlenir.
const bookDownloads = new Map();

function downloadBook(slug, onProgress = () => {}) {
  if (!/^[a-z0-9-]{1,80}$/.test(String(slug))) return Promise.reject(new Error('Geçersiz kitap'));
  if (bookDownloads.has(slug)) return bookDownloads.get(slug);
  const task = (async () => {
    const response = await fetch(`/api/books/${slug}/package`, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`Kitap indirilemedi (${response.status})`);
    const total = Number(response.headers.get('X-Package-Size')) || 0;
    const text = await readTextWithProgress(response, total, onProgress);
    const data = JSON.parse(text);
    if (!data?.success || !data.base || !Array.isArray(data.books) || !data.books.length || !Array.isArray(data.sections)) {
      throw new Error('Kitap paketi bozuk');
    }
    if (data.books.some(book => book.kind === 'risale')) await readRisaleGlossary();
    const cache = await openBooksCache();
    await cache.put(bookPackageKey(data.base), new Response(text, {
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    }));
    bookPackageMemo.delete(data.base);
    const index = await readBooksIndex();
    const downloadedAt = Date.now();
    for (const book of data.books) {
      index.books[book.slug] = {
        base: data.base,
        title: book.title,
        kind: book.kind,
        contentVersion: data.contentVersion,
        downloadedAt,
        bytes: total || new TextEncoder().encode(text).length
      };
    }
    await writeBooksIndex(index);
    return index;
  })();
  bookDownloads.set(slug, task);
  task.finally(() => bookDownloads.delete(slug)).catch(() => {});
  return task;
}

// Kitabı ve aynı paketi paylaşan kitapları (Kur'an ↔ Mealli Kur'an) cihazdan kaldırır.
async function removeBook(slug) {
  const index = await readBooksIndex();
  const entry = index.books[slug];
  if (!entry) return index;
  for (const [key, value] of Object.entries(index.books)) {
    if (value.base === entry.base) delete index.books[key];
  }
  const cache = await openBooksCache();
  await cache.delete(bookPackageKey(entry.base));
  bookPackageMemo.delete(entry.base);
  await writeBooksIndex(index);
  return index;
}

// Uygulama açılışındaki tazelemede: sunucudaki sürümü değişen indirilmiş kitaplar yeniden iner.
async function refreshDownloadedBooks() {
  const index = await readBooksIndex();
  const bases = [...new Set(Object.values(index.books).map(entry => entry.base))];
  // Yalnız çevrimiçi okuma sırasında saklanmış lügat de güncel kalsın.
  const cachedGlossary = await matchCache(RISALE_GLOSSARY_URL);
  if (!bases.length) {
    if (cachedGlossary) await downloadRisaleGlossary();
    return;
  }
  const response = await fetch('/api/books', { cache: 'no-cache' });
  if (!response.ok) throw new Error(`Kitap listesi alınamadı (${response.status})`);
  const { books = [] } = await response.json();
  // Eski indirmelerde lügat ya da dizinde kitap türü bulunmayabilir.
  if (cachedGlossary || books.some(book => book.kind === 'risale' && index.books[book.slug])) {
    await downloadRisaleGlossary().catch(error => console.warn('Lügat güncellenemedi:', error));
  }
  const latest = new Map(books.map(book => [book.slug, book.contentVersion]));
  // Paketi paylaşan yeni bir kitap eklenmişse (Mealli Cevşen) sürüm aynı kalsa da paket yeniden iner.
  const stale = bases.filter(base => {
    const version = latest.get(base);
    return version && (Object.values(index.books).some(entry => entry.base === base && entry.contentVersion !== version)
      || books.some(book => book.contentOf === base && !index.books[book.slug]));
  });
  await runLimited(stale, 1, base => downloadBook(base));
}

async function ensureAutoDownloadedBooks() {
  const index = await readBooksIndex();
  const cache = await openBooksCache();
  for (const slug of AUTO_DOWNLOADED_BOOKS) {
    const entry = index.books[slug];
    if (entry && await cache.match(bookPackageKey(entry.base))) continue;
    await downloadBook(slug);
  }
}

function belongsToBookCollection(bookKind, collection) {
  return bookKind === collection || (collection === 'kuran' && ['cevsen', 'tesbihat', 'evrad'].includes(bookKind));
}

// `sizes`: sayfanın bildiği yaklaşık paket boyutları ({ slug: bayt }). Yüzde boyuta göre ilerler; yoksa kitaplar eşit sayılır.
async function downloadBookCollection(collection, onProgress, sizes) {
  const response = await networkFirst('/api/books');
  if (!response.ok) throw new Error('Kitap listesi alınamadı');
  const data = await response.json();
  const books = (Array.isArray(data.books) ? data.books : []).filter(book => belongsToBookCollection(book.kind, collection));
  if (!books.length) throw new Error('Koleksiyonda indirilecek kitap bulunamadı');
  if (collection === 'risale') await readRisaleGlossary();

  let index = await readBooksIndex();
  const cache = await openBooksCache();
  const bases = [...new Set(books.map(book => book.contentOf || book.slug))];
  const known = bases.map(base => Number(sizes?.[base]) || 0).filter(Boolean);
  const average = known.length ? known.reduce((sum, bytes) => sum + bytes, 0) / known.length : 1;
  const weightOf = base => Number(sizes?.[base]) || average;
  const total = bases.reduce((sum, base) => sum + weightOf(base), 0);
  let done = 0;
  onProgress(0, total);
  for (const base of bases) {
    const group = books.filter(book => (book.contentOf || book.slug) === base);
    const current = group.every(book => {
      const entry = index.books[book.slug];
      return entry && entry.contentVersion === book.contentVersion;
    });
    if (!current || !await cache.match(bookPackageKey(base))) {
      index = await downloadBook(base, (loaded, bytes) => {
        if (bytes) onProgress(done + weightOf(base) * Math.min(1, loaded / bytes), total);
      });
    }
    done += weightOf(base);
    onProgress(done, total);
  }
}

async function removeBookCollection(collection) {
  const index = await readBooksIndex();
  const bases = new Set();
  for (const [slug, entry] of Object.entries(index.books)) {
    if (AUTO_DOWNLOADED_BOOKS.includes(slug)) continue;
    // Eski indirme kayıtlarında tür yalnızca paketin künyesinde bulunur.
    const bookKind = entry.kind || (await readBookPackage(entry.base))?.books.get(slug)?.kind;
    // Önceki sürümün ayrı Elmalılı paketi de koleksiyonla birlikte silinsin.
    if (belongsToBookCollection(bookKind, collection) || (collection === 'kuran' && slug === 'elmalili-tefsiri')) {
      bases.add(entry.base);
    }
  }
  for (const base of bases) {
    const slug = Object.keys(index.books).find(key => index.books[key].base === base);
    await removeBook(slug);
  }
  if (collection === 'risale') await (await openBooksCache()).delete(RISALE_GLOSSARY_URL);
}

// Aynı cihazdaki istekler ve arka plan güncellemesi kitap dizinini sırayla değiştirir.
let downloadQueue = Promise.resolve();

function queueDownload(operation) {
  const task = downloadQueue.then(operation);
  downloadQueue = task.catch(() => {});
  return task;
}

async function handleBookMessage(data, port) {
  const reply = message => {
    try {
      port?.postMessage(message);
    } catch (_error) {
      // Sayfa kapandıysa yanıtın gideceği yer yoktur.
    }
  };
  try {
    const progress = (loaded, total) => reply({ type: 'progress', loaded, total });
    const { collection } = data;
    if (data.type === 'book-download') {
      await queueDownload(() => downloadBook(data.slug, progress));
    } else if (data.type === 'book-remove') {
      await queueDownload(() => removeBook(data.slug));
    } else if (data.type === 'book-download-collection' || data.type === 'book-remove-collection') {
      if (!['kuran', 'risale', 'makaleler'].includes(collection)) throw new Error('Geçersiz koleksiyon');
      await queueDownload(() => {
        if (data.type === 'book-download-collection') {
          return collection === 'makaleler' ? downloadArticles(progress) : downloadBookCollection(collection, progress, data.sizes);
        }
        return collection === 'makaleler' ? removeArticles() : removeBookCollection(collection);
      });
    } else if (data.type !== 'book-list') {
      throw new Error('Bilinmeyen kitap isteği');
    }
    const [{ books }, articles] = await Promise.all([readBooksIndex(), readArticleDownload()]);
    reply({ type: 'result', ok: true, books, articles });
  } catch (error) {
    console.warn('Kitap isteği tamamlanamadı:', error);
    reply({ type: 'result', ok: false, message: error?.message || 'Kitap isteği tamamlanamadı' });
  }
}

async function warmOfflineContent({ prayerLocationId } = {}) {
  const locationId = Number.parseInt(prayerLocationId, 10);
  await cacheShell();
  await settleAll([
    ...OFFLINE_DATA_URLS.map(refresh),
    cacheIfMissing(ARTICLE_FALLBACK_IMAGE),
    ...ARTICLE_READER_FONTS.map(url => cacheIfMissing(url)),
    cacheIfMissing(ARABIC_FONT),
    ...ZIKIR_SOUNDS.map(url => cacheIfMissing(url)),
    Number.isInteger(locationId) && locationId > 0 ? refresh(prayerTimesUrl(locationId)) : null,
    Number.isInteger(locationId) && locationId > 0 ? refresh(prayerMonthUrl(locationId, istanbulMonthKey())) : null,
    cacheFonts()
  ].filter(Boolean));
  await queueDownload(refreshDownloadedBooks).catch(error => console.warn('İndirilen kitaplar güncellenemedi:', error));
  await queueDownload(ensureAutoDownloadedBooks).catch(error => console.warn('Tesbihat kitabı indirilemedi:', error));
  await cacheTefekkurImages();
}
