export const ROUTES = Object.freeze({
  sayfam: {
    name: 'sayfam',
    path: '/sayfam',
    fragment: '/fragments/sayfam.html',
    title: 'Sayfam',
    requiresGroup: false
  },
  groups: {
    name: 'groups',
    navigationName: 'sayfam',
    path: '/gruplar',
    fragment: '/fragments/gruplar.html',
    title: 'Gruplar',
    requiresGroup: false
  },
  okumalar: {
    name: 'okumalar',
    navigationName: 'sayfam',
    fragment: ['/fragments/group-header.html', '/fragments/okumalar.html'],
    title: 'Okumalar',
    requiresGroup: true
  },
  tesbihat: {
    name: 'tesbihat',
    path: '/tesbihat',
    fragment: '/fragments/tesbihat.html',
    title: 'Tesbihat',
    requiresGroup: false
  },
  videos: {
    name: 'videos',
    path: '/videolar',
    fragment: '/fragments/videos.html',
    title: 'Videolar',
    requiresGroup: false
  },
  tefekkur: {
    name: 'tefekkur',
    path: '/tefekkur',
    fragment: '/fragments/tefekkur.html',
    title: 'Tefekkür',
    requiresGroup: false
  },
  // Kitaplık: kitaplar (Kur'an-ı Kerim, Risale-i Nur) ve makaleler.
  library: {
    name: 'library',
    path: '/kitaplik',
    fragment: '/fragments/library.html',
    title: 'Kitaplık',
    requiresGroup: false
  }
});

export const ROUTE_ASSETS = Object.freeze({
  sayfam: {
    scripts: ['sayfam.min.js'],
    styles: ['sayfam.min.css']
  },
  groups: {
    scripts: ['groups-directory.min.js'],
    styles: ['groups-directory.min.css']
  },
  okumalar: {
    scripts: ['okumalar.min.js'],
    styles: ['okumalar.min.css']
  },
  tesbihat: { scripts: ['tesbihat.min.js'], styles: ['tesbihat.min.css'] },
  videos: { scripts: ['videos.min.js'], styles: ['videos.min.css'] },
  tefekkur: { scripts: ['tefekkur.min.js'], styles: ['tefekkur.min.css'] },
  library: { scripts: ['articles.min.js'], styles: ['articles.min.css'] }
});

// Tesbihat › Araçlar eskiden Tefekkür sekmesindeydi (/tefekkur?bolum=zikirmatik…); eski adresler (ana ekran araçları,
// kısayollar, paylaşılan bağlantılar) yeni yerine gider: /tesbihat?arac=… Sunucu da aynı yönlendirmeyi yapar (page.routes.js).
export const TESBIHAT_TOOLS = Object.freeze(['zikirmatik', 'kible', 'imsakiye', 'camiler']);

// Tesbihat'ın ana ekran kısayolu da bir kitap gibi eklenir (tesbihat-shortcut.js; uygulama her kısayolu
// /kitaplik?kitap=… ile açar) ve o anki vaktin tesbihatına gider. Soğuk açılışta aynısını app-shell.html yapar.
export function legacyRedirectPath(pathname, search = '') {
  const path = String(pathname).replace(/\/+$/, '').toLowerCase();
  if (path === '/kitaplik' && new URLSearchParams(search).get('kitap') === 'tesbihat-simdi') return '/tesbihat?vakit=simdi';
  if (path !== '/tefekkur') return null;
  const section = new URLSearchParams(search).get('bolum');
  return TESBIHAT_TOOLS.includes(section) ? `/tesbihat?arac=${section}` : null;
}

const GROUP_ROUTE_PATTERN = /^\/grup\/([^/]+)\/?$/i;

export function decodeGroupId(value) {
  try {
    return decodeURIComponent(value);
  } catch (_error) {
    return value;
  }
}

export function resolveRoute(pathname) {
  const path = String(pathname || '/');
  const groupMatch = path.match(GROUP_ROUTE_PATTERN);
  if (groupMatch) {
    return { ...ROUTES.okumalar, groupId: decodeGroupId(groupMatch[1]) };
  }

  const globalRoute = Object.values(ROUTES).find(route => route.path === path.replace(/\/$/, '') || route.path === path);
  return globalRoute ? { ...globalRoute, groupId: null } : null;
}

export function groupRoutePath(groupId) {
  if (!groupId) return '/gruplar';
  return `/grup/${encodeURIComponent(groupId)}/`;
}

export function canonicalPath(route) {
  if (!route) return '/';
  return route.requiresGroup ? groupRoutePath(route.groupId) : route.path;
}
