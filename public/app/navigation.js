import { groupRoutePath, resolveRoute } from './route-config.js';

const LAST_READING_PATH_KEY = 'rotakip:last-okumalar-path';
const LAST_TAB_PATH_KEY = 'rotakip:last-tab-path';
const SAYFAM_TAB_PATH_KEY = 'rotakip:sayfam-tab-path';
// Açılışta ikonların belirme süresi (shell.css'teki .icons-visible geçişiyle aynı olmalı).
const ICON_REVEAL_MS = 200;
// Yazı tipi bu sürede gelmezse ikonlar beklenmeden görünür yapılır.
const ICON_FONT_TIMEOUT_MS = 1500;

function persistentGet(key) {
  try { return localStorage.getItem(key); } catch (_error) { return null; }
}

function persistentSet(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (_error) {
    return false;
  }
}

function normalizeReadingPath(pathname) {
  if (pathname === '/gruplar') return pathname;
  const route = resolveRoute(pathname);
  return route?.requiresGroup && route.groupId ? groupRoutePath(route.groupId) : null;
}

// Açılışta regular ikonları yumuşakça belirtir; geçiş bitince çözülür.
function revealOutlineIcons(nav) {
  return new Promise(resolve => {
    window.requestAnimationFrame(() => {
      // Gizli başlangıç hâli hesaplanmadan sınıf eklenirse geçiş oynamaz.
      void nav.offsetWidth;
      nav.classList.add('icons-visible');
      window.setTimeout(resolve, ICON_REVEAL_MS);
    });
  });
}

// Önce regular ikonlar belirir, ardından aktif sekmenin ikonu solid hâline geçer.
export function initializeNavigationIcons(nav = document.getElementById('appNavigation')) {
  if (!nav || nav.dataset.iconLayers === 'true') return;
  nav.dataset.iconLayers = 'true';

  nav.querySelectorAll('a[data-route]').forEach(link => {
    const outlineIcon = link.querySelector(':scope > i');
    if (!outlineIcon) return;

    const iconStack = document.createElement('span');
    iconStack.className = 'app-navigation-icon';
    iconStack.setAttribute('aria-hidden', 'true');
    outlineIcon.classList.add('app-navigation-icon-outline');

    const filledIcon = outlineIcon.cloneNode(true);
    filledIcon.classList.remove('fa-regular', 'app-navigation-icon-outline');
    filledIcon.classList.add('fa-solid', 'app-navigation-icon-filled');

    outlineIcon.replaceWith(iconStack);
    iconStack.append(outlineIcon, filledIcon);
  });

  if (!document.fonts || typeof document.fonts.load !== 'function') {
    nav.classList.add('icons-visible', 'icons-ready');
    return;
  }

  const outlineRevealed = Promise.race([
    document.fonts.load('400 1em "Font Awesome 7 Free"').catch(() => {}),
    new Promise(resolve => { window.setTimeout(resolve, ICON_FONT_TIMEOUT_MS); })
  ]).then(() => revealOutlineIcons(nav));

  Promise.all([
    outlineRevealed,
    document.fonts.load('900 1em "Font Awesome 7 Free"')
  ]).then(() => {
    window.requestAnimationFrame(() => nav.classList.add('icons-ready'));
  }).catch(() => {});
}

export function rememberReadingPath(pathname) {
  const normalizedPath = normalizeReadingPath(pathname);
  if (!normalizedPath) return;
  persistentSet(LAST_READING_PATH_KEY, normalizedPath);
}

// Android uygulaması her zaman /tesbihat ile açılır; app-shell.html'deki açılış betiği bu anahtardaki
// son sekmeye yönlendirir (anahtar adı iki yerde aynı olmalı).
export function rememberLastTabPath(pathname) {
  if (pathname) persistentSet(LAST_TAB_PATH_KEY, pathname);
}

export function getRememberedReadingPath() {
  return normalizeReadingPath(persistentGet(LAST_READING_PATH_KEY)) || '/gruplar';
}

// Sayfam sekmesinde en son açık kalan sayfa. Grup sayfasıysa başka sekmeden Sayfam'a dönünce o grup, bırakılan
// bölümüyle açılır; grup sayfasındayken Sayfam'a dokunmak her zaman /sayfam'a gider.
export function rememberSayfamTabPath(pathname) {
  persistentSet(SAYFAM_TAB_PATH_KEY, pathname);
}

function sayfamTabPath() {
  const route = resolveRoute(persistentGet(SAYFAM_TAB_PATH_KEY));
  if (!route?.requiresGroup || !route.groupId) return '/sayfam';
  const section = window.RoTaKipOkumalarSections?.active;
  return `${groupRoutePath(route.groupId)}${section && section !== 'ben' ? `?bolum=${section}` : ''}`;
}

function setNavigationSelection(nav, selectedRoute) {
  if (nav.dataset.activeRoute === selectedRoute) return;
  nav.querySelectorAll('[data-route]').forEach(link => {
    const active = link.dataset.route === selectedRoute;
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  nav.dataset.activeRoute = selectedRoute;
}

export function configureNavigation(route, onNavigate) {
  const nav = document.getElementById('appNavigation');
  if (!nav) return;
  initializeNavigationIcons(nav);
  setNavigationSelection(nav, route.navigationName || route.name);

  if (nav.dataset.bound === 'true') return;
  nav.dataset.bound = 'true';
  let tapFeedbackTimer = null;
  nav.addEventListener('click', event => {
    const link = event.target.closest('a[data-route]');
    if (!link) return;
    const links = Array.from(nav.querySelectorAll('a[data-route]'));
    window.clearTimeout(tapFeedbackTimer);
    links.forEach(item => item.classList.remove('is-tap-feedback'));
    void link.offsetWidth;
    link.classList.add('is-tap-feedback');
    tapFeedbackTimer = window.setTimeout(() => link.classList.remove('is-tap-feedback'), 600);
    const returnsToSayfam = link.dataset.route === 'sayfam' && nav.dataset.activeRoute !== 'sayfam';
    const url = new URL(returnsToSayfam ? sayfamTabPath() : link.href, window.location.origin);
    if (url.origin !== window.location.origin) return;
    event.preventDefault();
    if (`${url.pathname}${url.search}${url.hash}` === `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      return;
    }
    setNavigationSelection(nav, link.dataset.route);
    onNavigate(url);
  });
}
