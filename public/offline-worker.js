// RoTaKip Android uygulamasının internetsiz çalışma işçisi (Service Worker).
// Yalnızca uygulamada kaydedilir (src/client/shared/native-app.js); web sitesinde kayıtlı değildir.
// Amaç: Tesbihat ve Tefekkür sekmeleri internet yokken de açılsın, Kitaplık'ta makale kart listesi görünsün ve
// makaleler okunabilsin (tam metinler /api/articles/offline paketiyle, görselleri public/images/articles/
// klasöründen ilk açılıştan sonra arka planda iner; bir görsel inmediyse kartta /images/default-article.png
// çıkar, okuma sayfasında kapak gizlenir) ve kullanıcının "İndir" dediği kitaplar (Kur'an, Risale-i Nur…)
// internetsiz okunsun (ayrı BOOKS_CACHE_NAME önbelleği; bkz. "Kitaplık (kitaplar)").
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
  /^\/api\/articles\/preview$/,
  // Kitap listesi. Kitap künyesi ve bölümleri ayrıca ele alınır (BOOK_API_PATTERN).
  /^\/api\/books$/
];

// ---------- Kitaplık (kitaplar) ayarları ----------
// İndirilen kitaplar ayrı önbellekte durur: işçi sürümü değişince (CACHE_NAME) silinmez, yalnız kullanıcı
// kaldırınca ya da kitap yeni sürümle yeniden inince değişir.
const BOOKS_CACHE_NAME = 'rotakip-books-v1';
const BOOKS_INDEX_KEY = '/__rotakip-books/index';
const bookPackageKey = base => `/__rotakip-books/package/${base}`;
// Kitap künyesi (`/api/books/<slug>`) ve bölümleri (`/api/books/<slug>/sections`). Paket adresi yakalanmaz.
const BOOK_API_PATTERN = /^\/api\/books\/([a-z0-9-]{1,80})(\/sections)?$/;
// src/server/modules/books/book.service.js MAX_SECTIONS_PER_REQUEST ile aynı.
const BOOK_MAX_SECTIONS = 20;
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
  const type = event.data?.type;
  if (type === 'warm-offline-content') {
    event.waitUntil(warmOfflineContent(event.data).catch(error => {
      console.warn('İnternetsiz içerik indirilemedi:', error);
    }));
    return;
  }
  // Kitap indirme/kaldırma/listeleme (src/client/features/articles/book-downloads.js); yanıt mesaj kanalından döner.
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
    const articleDetail = url.pathname.match(ARTICLE_DETAIL_PATTERN);
    if (articleDetail) {
      event.respondWith(handleArticleDetail(request, articleDetail[1].toLowerCase()));
      return;
    }
    if (url.pathname === '/api/articles') {
      event.respondWith(handleArticleList(request, url));
      return;
    }
    const bookApi = url.pathname.match(BOOK_API_PATTERN);
    if (bookApi) {
      event.respondWith(handleBookApi(request, url, bookApi[1], Boolean(bookApi[2])));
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

// ---------- Kitaplık (kitaplar) ----------
// Kullanıcı bir kitabı "İndir" deyince (book-downloads.js → `book-download` mesajı) kitabın tam paketi
// (`/api/books/<slug>/package`: tüm sure/sayfalar + aynı bölümleri paylaşan kitapların künyeleri)
// BOOKS_CACHE_NAME'e yazılır. İndirilmiş kitabın künye ve bölüm istekleri bundan sonra internet olsa da
// paketten yanıtlanır (anında, internetsiz). İndirilmemiş kitaplar ağdan gelir; açılan sayfalar
// networkFirst ile saklanır. Uygulama açılışındaki tazelemede (warmOfflineContent) sürümü değişen
// paketler yeniden iner. Dizin: { books: { <slug>: { base, title, contentVersion, downloadedAt, bytes } } }.

async function openBooksCache() {
  return caches.open(BOOKS_CACHE_NAME);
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
    if (bookPackage.sections.has(index)) sections.push(bookPackage.sections.get(index));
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

async function handleBookApi(request, url, slug, wantsSections) {
  const entry = (await readBooksIndex()).books[slug];
  if (entry) {
    const bookPackage = await readBookPackage(entry.base);
    if (bookPackage) {
      if (!wantsSections && bookPackage.books.has(slug)) {
        return jsonResponse({ success: true, book: bookPackage.books.get(slug) });
      }
      const body = wantsSections ? packageSectionsBody(bookPackage, slug, url.searchParams) : null;
      if (body) return jsonResponse(body);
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
  if (!bases.length) return;
  const response = await fetch('/api/books', { cache: 'no-cache' });
  if (!response.ok) throw new Error(`Kitap listesi alınamadı (${response.status})`);
  const { books = [] } = await response.json();
  const latest = new Map(books.map(book => [book.slug, book.contentVersion]));
  const stale = bases.filter(base => {
    const version = latest.get(base);
    return version && Object.values(index.books).some(entry => entry.base === base && entry.contentVersion !== version);
  });
  await runLimited(stale, 1, base => downloadBook(base));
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
    let index;
    if (data.type === 'book-download') {
      index = await downloadBook(data.slug, (loaded, total) => reply({ type: 'progress', loaded, total }));
    } else if (data.type === 'book-remove') {
      index = await removeBook(data.slug);
    } else if (data.type === 'book-list') {
      index = await readBooksIndex();
    } else {
      throw new Error('Bilinmeyen kitap isteği');
    }
    reply({ type: 'result', ok: true, books: index.books });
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
    Number.isInteger(locationId) && locationId > 0 ? refresh(prayerTimesUrl(locationId)) : null,
    Number.isInteger(locationId) && locationId > 0 ? refresh(prayerMonthUrl(locationId, istanbulMonthKey())) : null,
    cacheFonts()
  ].filter(Boolean));
  // Yeni makale paketi bir sonraki internetsiz istekte okunur.
  offlineArticlesPromise = null;
  // Kullanıcının indirdiği kitaplar görsellerden önce güncellenir (yalnız sürümü değişenler iner).
  await refreshDownloadedBooks().catch(error => console.warn('İndirilen kitaplar güncellenemedi:', error));
  // Görseller en sona bırakılır: en büyük indirmeler bunlardır (Tefekkür ~6 MB, makaleler ~34 MB) ve
  // yalnızca bir kez iner; inenler atlanır, yarıda kalan indirme bir sonraki tazelemede kaldığı yerden sürer.
  await cacheTefekkurImages();
  await cacheArticleImages();
}
