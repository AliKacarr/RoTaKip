import { ROUTES, ROUTE_ASSETS, canonicalPath, legacyRedirectPath, resolveRoute } from './route-config.js';
import { describeConnectionError, initializeConnectivityMonitor, isNativeApp } from './connectivity.js';
import { createFragmentView, mountFragment, preloadFragment } from './fragment-loader.js';
import { loadAssetManifest, loadBundleScripts, loadBundleStyles, preloadBundle } from './asset-loader.js';
import {
  invalidateGroupContext,
  loadGroupData,
  prefetchCeteleEntries,
  prefetchGroupData,
  resolveGroupContext
} from './group-context.js';
import {
  configureNavigation,
  getRememberedReadingPath,
  initializeNavigationIcons,
  rememberLastTabPath,
  rememberReadingPath,
  rememberSayfamTabPath
} from './navigation.js';
import {
  initializeScrollManager,
  resetRouteScroll,
  setScrollToTopEnabled
} from './scroll-manager.js';

const COMMON_SCRIPTS = ['shell.min.js'];
const GROUP_COMMON_SCRIPTS = ['group-common.min.js'];
const GROUP_UI_SCRIPTS = ['group-ui.min.js'];
// Hızlı açılışta yükleyicinin göz kırpar gibi görünüp kaybolmaması için kısa bir alt sınır.
const ROUTE_TRANSITION_MIN_VISIBLE_MS = 400;
// Solma bitişi bildirilmezse (ör. uygulama arka plana alınırsa) yükleyici en geç bu sürede kaldırılır.
const LOADER_FADE_TIMEOUT_MS = 1200;
// Geçiş başlamadan önce karelerin akıcılaşması bu kadar beklenir; o anda uzun bir takılma sürüyorsa
// geçiş ona denk gelmesin diye bitmesi beklenir (en çok ikinci süre kadar).
const STEADY_FRAMES_TIMEOUT_MS = 1500;
const STEADY_FRAMES_MAX_MS = 3000;
// Girişsiz açılışta sekme, karşılama ekranı belirince hazırlanır; hesap yanıtı gecikirse en çok bu kadar beklenir.
const GATE_WAIT_TIMEOUT_MS = 5000;
// Sekme değişirken eski sayfa bu sürede solar; o sırada yenisi hazırlanır. Yenisinin girişi shell.css'tedir.
const TAB_LEAVE_MS = 140;
// Yeni sekmenin ağır ilk çizimi en çok bu kadar beklenir (sonra giriş yine de başlar).
const TAB_STEADY_FRAMES = Object.freeze({ count: 2, timeoutMs: 200 });
// Arka planda henüz hazırlanmamış sekme bu sürede gelmezse Ro Ta Kip gösterilir.
const SLOW_TAB_LOADER_MS = 500;
// Sekmeler arka planda birer birer hazırlanır; ağı bekleyen sekme sıradakini en çok bu kadar tutar.
const WARMUP_ORDER = Object.freeze(['okumalar', 'tesbihat', 'library', 'tefekkur', 'sayfam', 'videos', 'groups']);
const WARMUP_STEP_MAX_MS = 1200;
// Yavaş telefonda tarayıcı hiç boşta kalmayabilir; her adım en çok bu kadar bekler.
const WARMUP_IDLE_MAX_MS = 600;
// Arka plan hazırlığı, ekrana dokunulurken/kaydırılırken bekler (en çok ikinci süre kadar).
const WARMUP_QUIET_MS = 400;
const WARMUP_QUIET_MAX_MS = 6000;
const OKUMALAR_BACKGROUND_ASSETS = {
  statistics: {
    scripts: ['statistics.min.js'],
    styles: ['statistics.min.css']
  },
  management: {
    scripts: ['management.min.js'],
    styles: ['management.min.css']
  },
  groupUi: {
    scripts: GROUP_UI_SCRIPTS,
    styles: []
  }
};

const tabContent = document.getElementById('tabContent');
const footerRoot = document.getElementById('footerRoot');
const FOOTER_FRAGMENT = '/fragments/footer.html';
const globalOverlayRoot = document.getElementById('globalOverlayRoot');
const overlayRoot = document.getElementById('overlayRoot');
const initialTabLoader = document.getElementById('initialTabLoader');
const backgroundViewRoot = document.createElement('div');
backgroundViewRoot.hidden = true;
backgroundViewRoot.setAttribute('aria-hidden', 'true');
document.body.appendChild(backgroundViewRoot);
const viewCache = new Map();
const lifecycleCache = new WeakMap();
const warmedViews = new WeakSet();
const measuredViews = new WeakSet();
// Arka planda hazırlanan sekmenin hangi adreste hazırlandığı. Sekme o adrese göre çizilir; ilk açılışta adres
// değişmişse (ör. /tesbihat'ta hazırlanan Tefekkür, /tefekkur?bolum=ayet olarak açılırsa) sekme yeniden senkronlanmalıdır.
const warmedUrls = new WeakMap();
const currentUrlKey = () => `${window.location.pathname}${window.location.search}`;
const globalWarmups = new Map();
const groupWarmups = new Map();
const okumalarStyleLinks = new Set();
let activeView = null;
let activeLifecycle = null;
// Son gösterilen sekme: sekme içi geçişlerde (ör. Tefekkür'de bölümden geri dönmek) "sekme açıldı" tekrar kaydedilmez.
let activeRouteName = null;
let mountedGroupId = null;
// Grup sayfasına hangi sekmeden gelindi (Sayfam / Gruplar dizini): sol üstteki ok oraya döner.
let groupOriginRouteName = null;
// Doğrudan açılan grup sayfasında ok Sayfam'a gider (Gruplarım orada).
window.RoTaKipGroupBackPath = () => (groupOriginRouteName === 'groups' ? '/gruplar' : '/sayfam');
let navigationSequence = 0;
let routeTransitionLoader = null;
// Sekme değişirken solan görünüm: { view, animations, started, finished }.
let leavingTab = null;
let lastInputAt = 0;
let okumalarStylesEnabled = false;

window.invalidateRoTaKipGroupCache = function invalidateRoTaKipGroupCache(groupId) {
  if (!groupId) return;
  invalidateGroupContext(groupId);
  groupWarmups.clear();
};

function setOkumalarStylesEnabled(enabled) {
  okumalarStylesEnabled = enabled === true;
  okumalarStyleLinks.forEach(link => {
    link.disabled = !okumalarStylesEnabled;
  });
}

async function loadOkumalarStyles(fileNames) {
  const links = await loadBundleStyles(fileNames);
  links.forEach(link => {
    okumalarStyleLinks.add(link);
    link.disabled = !okumalarStylesEnabled;
  });
  return links;
}

function waitForStyleApplication(styleLinks) {
  const hasEnabledStyle = styleLinks.some(link => link?.isConnected && !link.disabled);
  if (!hasEnabledStyle) return Promise.resolve();
  return new Promise(resolve => {
    window.requestAnimationFrame(() => window.requestAnimationFrame(resolve));
  });
}

function showStatus() {}

function routeUsesFullScreenLoader() {
  return false;
}

function hideStatus() {
  return Promise.resolve();
}

function hasInitialTabLoader() {
  return Boolean(initialTabLoader?.isConnected);
}

function keepInitialTabLoaderVisible() {
  if (!hasInitialTabLoader()) return;
  initialTabLoader.classList.remove('is-leaving', 'is-uncovering');
  document.body.classList.add('initial-tab-loading');
  tabContent.classList.add('is-initial-loading');
}

function waitForNextPaint() {
  return new Promise(resolve => {
    window.requestAnimationFrame(() => window.requestAnimationFrame(resolve));
  });
}

// Art arda `count` kare zamanında gelene kadar bekler: ağır çizim sürerken başlayan solma, ekranda görünmeden biter.
function waitForSteadyFrames({ count = 3, timeoutMs = STEADY_FRAMES_TIMEOUT_MS, maxMs = STEADY_FRAMES_MAX_MS } = {}) {
  return new Promise(resolve => {
    const startedAt = window.performance.now();
    let previous = 0;
    let steady = 0;
    let done = false;
    const finish = () => {
      done = true;
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, maxMs);
    const tick = () => {
      if (done) return;
      const now = window.performance.now();
      const frame = previous ? now - previous : Infinity;
      previous = now;
      steady = frame < 50 ? steady + 1 : 0;
      if (steady >= count || (now - startedAt > timeoutMs && frame < 150)) finish();
      else window.requestAnimationFrame(tick);
    };
    window.requestAnimationFrame(tick);
  });
}
// Giriş kapısı da (shared/auth-gate.js) aynı beklemeyi kullanır.
window.waitForRoTaKipSteadyFrames = waitForSteadyFrames;

// Sekme çok hızlı hazır olsa da Ro Ta Kip belirmesini tamamlar.
async function waitForLoaderEntrance() {
  const entrance = initialTabLoader?.querySelector('.route-loader')?.getAnimations() || [];
  if (!entrance.length) return;
  await Promise.race([
    Promise.allSettled(entrance.map(animation => animation.finished)),
    new Promise(resolve => { window.setTimeout(resolve, LOADER_FADE_TIMEOUT_MS); })
  ]);
}

// Açık sekmeyi (ve alt bilgisini) soldurur. Görünüm yerinde kalır; yerine yenisi, solma bitince konur. Ekran kartında
// oynadığı için yeni sekme hazırlanırken takılmaz; `started`, ağır işin solmanın ilk karesini yutmaması için beklenir.
function leaveActiveTab() {
  const view = activeView;
  if (leavingTab?.view === view) return leavingTab;
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Henüz görünmemiş sekmeden vazgeçildiyse (art arda dokunma) ya da hata ekranı açıksa solacak sekme yoktur.
  if (!view?.isConnected || !view.classList.contains('visible') || still || document.visibilityState !== 'visible') {
    return { started: Promise.resolve(), finished: Promise.resolve() };
  }
  releaseLeavingTab();
  const animations = [view, footerRoot].map(element => element.animate(
    [{ opacity: window.getComputedStyle(element).opacity }, { opacity: 0 }],
    { duration: TAB_LEAVE_MS, easing: 'ease-out', fill: 'forwards' }
  ));
  const settle = (key, timeoutMs) => Promise.race([
    Promise.allSettled(animations.map(animation => animation[key])),
    new Promise(resolve => { window.setTimeout(resolve, timeoutMs); })
  ]);
  leavingTab = { view, animations, started: settle('ready', 100), finished: settle('finished', TAB_LEAVE_MS * 3) };
  return leavingTab;
}

// Solan görünüm yerinden kalkınca (ya da ona geri dönülünce) solma etkisi kaldırılır; alt bilgi yeni sekmeyle girer.
function releaseLeavingTab() {
  leavingTab?.animations.forEach(animation => animation.cancel());
  leavingTab = null;
}

// Yükleyiciyi soldurur ve solma gerçekten bitince çözülür (süre shell.css'te). Sabit bir zamanlayıcı kullanılmaz:
// telefonda içeriğin ilk çizimi kareleri geciktirince süre, solma ekranda görünmeden dolar ve yükleyici birden kaybolur.
async function fadeOutLoader(loader) {
  loader.classList.add('is-leaving');
  const transitions = loader.getAnimations();
  if (!transitions.length) return;
  await Promise.race([
    Promise.allSettled(transitions.map(transition => transition.finished)),
    new Promise(resolve => { window.setTimeout(resolve, LOADER_FADE_TIMEOUT_MS); })
  ]);
}

async function hideInitialTabLoader(expectedSequence = null) {
  // Bu sırada yeni bir gezinme başladıysa yükleyiciyi o gezinme görünür tutar ve kendisi kapatır.
  const isStale = () => expectedSequence !== null && expectedSequence !== navigationSequence;
  if (isStale()) return false;
  if (hasInitialTabLoader()) {
    await fadeOutLoader(initialTabLoader);
    if (isStale()) return false;
    initialTabLoader.remove();
  }
  document.body.classList.remove('initial-tab-loading');
  tabContent.classList.remove('is-initial-loading');
  return true;
}

function removeRouteTransitionLoader(loader = routeTransitionLoader) {
  if (!loader) return;
  loader.remove();
  if (routeTransitionLoader === loader) routeTransitionLoader = null;
  if (!routeTransitionLoader) {
    document.body.classList.remove('initial-tab-loading');
    tabContent.classList.remove('is-initial-loading');
  }
}

function showRouteTransitionLoader(label, options = {}) {
  removeRouteTransitionLoader();
  const loader = document.createElement('div');
  loader.className = 'initial-tab-loader route-transition-loader';
  loader.setAttribute('role', 'status');
  loader.setAttribute('aria-label', label);
  loader.dataset.shownAt = String(window.performance.now());
  loader.dataset.minimumVisibleMs = String(
    Math.max(0, Number(options.minimumVisibleMs ?? ROUTE_TRANSITION_MIN_VISIBLE_MS) || 0)
  );
  loader.innerHTML = `
    <div class="route-loader" aria-hidden="true">
      <div class="route-loader-star">⭐</div>
      <div class="route-loader-lines">
        <div class="route-loader-line"><span>Ro</span></div>
        <div class="route-loader-line"><span>Ta</span></div>
        <div class="route-loader-line"><span>Kip</span></div>
      </div>
    </div>`;
  document.body.classList.add('initial-tab-loading');
  tabContent.classList.add('is-initial-loading');
  footerRoot.hidden = true;
  tabContent.appendChild(loader);
  routeTransitionLoader = loader;
  return loader;
}

async function hideRouteTransitionLoader(loader) {
  if (loader?.isConnected) {
    const shownAt = Number(loader.dataset.shownAt) || window.performance.now();
    const minimumVisibleMs = Number(loader.dataset.minimumVisibleMs) || 0;
    const elapsed = window.performance.now() - shownAt;
    const waitBeforeFade = Math.max(0, minimumVisibleMs - elapsed);
    await new Promise(resolve => { window.setTimeout(resolve, waitBeforeFade); });
    // Yeni hazırlanan sekmenin yerleşimi solmanın ilk karelerini yutmasın.
    await waitForNextPaint();
    if (loader.isConnected) await fadeOutLoader(loader);
  }
  removeRouteTransitionLoader(loader);
}

async function revealRouteAfterLoader(view, options = {}) {
  if (options.sequence !== undefined && options.sequence !== navigationSequence) return false;
  if (options.useInitialTabLoader) {
    // Yükleyici solarken içerik de girer (çapraz geçiş); ardışık olursa aradaki ~1 sn boş beyaz ekran görünür.
    // Solma, içeriğin (ağır olan) ilk karesi çizildikten sonra başlar; yoksa o karede takılıp atlanır.
    await waitForLoaderEntrance();
    if (options.sequence !== undefined && options.sequence !== navigationSequence) return false;
    options.beforeReveal?.();
    initialTabLoader?.classList.add('is-uncovering');
    await revealRouteContent(view, true);
    await waitForSteadyFrames();
    return hideInitialTabLoader(options.sequence);
  }
  if (options.crossfadeLoader) {
    // Beklenen sekme (Kitaplık, Tefekkür…) yükleyicinin altında belirir; yükleyici boş ekrana solmaz.
    options.transitionLoader.classList.add('is-uncovering');
    await revealRouteContent(view, true);
    await waitForSteadyFrames(TAB_STEADY_FRAMES);
    if (options.sequence !== navigationSequence) return false;
    await hideRouteTransitionLoader(options.transitionLoader);
    return true;
  }
  if (options.transitionLoader) await hideRouteTransitionLoader(options.transitionLoader);
  if (options.sequence !== undefined && options.sequence !== navigationSequence) return false;
  // Efekt, yükleyici kapandıktan sonra (içerik görünmeden hemen önce) kurulur; yoksa yükleyicinin arkasında oynayıp biter.
  options.beforeReveal?.();
  await revealRouteContent(view);
  return true;
}

function escapeText(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function renderError(error) {
  const connection = describeConnectionError(error);
  const icon = connection ? 'fa-wifi' : 'fa-circle-exclamation';
  const title = connection ? connection.title : 'İçerik açılamadı';
  const message = connection ? connection.message : (error.message || 'Beklenmeyen bir hata oluştu.');
  const actions = connection
    ? '<button type="button" class="route-error-retry" data-route-error-retry>Tekrar dene</button>'
    : '<a href="/gruplar">Gruplara dön</a>';
  tabContent.innerHTML = `<section class="route-error"${connection ? ' data-connection' : ''}><i class="fa-solid ${icon}" aria-hidden="true"></i><h1>${title}</h1><p>${escapeText(message)}</p>${actions}</section>`;
  tabContent.querySelector('[data-route-error-retry]')?.addEventListener('click', () => window.location.reload());
  footerRoot.hidden = true;
}

async function ensureShellFragments() {
  await mountFragment(globalOverlayRoot, '/fragments/global-overlays.html');
  initializeScrollManager();
}

// Footer yalnızca grup sayfasındadır (stili `okumalar` paketinde); öteki sayfalarda aynı bağlantılar ☰ menüsündedir.
async function ensureFooter() {
  if (footerRoot.firstElementChild) return;
  try {
    await mountFragment(footerRoot, FOOTER_FRAGMENT);
  } catch (error) {
    // Footer inmese de grup sayfası açılır.
    console.warn('Footer yüklenemedi:', error);
  }
}

function getViewCacheKey(route) {
  if (route.name === 'okumalar') return 'okumalar';
  return route.requiresGroup ? `${route.name}:${route.groupId}` : route.name;
}

function hasReadyCachedView(route) {
  const view = viewCache.get(getViewCacheKey(route));
  return Boolean(view && lifecycleCache.has(view));
}

async function getView(route) {
  const cacheKey = getViewCacheKey(route);
  if (!viewCache.has(cacheKey)) {
    const viewPromise = createFragmentView(route.fragment, route.name);
    viewCache.set(cacheKey, viewPromise);
  }
  const cachedView = viewCache.get(cacheKey);
  try {
    const view = await cachedView;
    if (viewCache.get(cacheKey) === cachedView) viewCache.set(cacheKey, view);
    return view;
  } catch (error) {
    if (viewCache.get(cacheKey) === cachedView) viewCache.delete(cacheKey);
    throw error;
  }
}

async function activateView(route, preparedView = null, options = {}) {
  const view = preparedView || await getView(route);
  if (activeView && activeView !== view) activeView.remove();
  const isReturningToOkumalar = route.name === 'okumalar' && lifecycleCache.has(view);
  const isPreparingGroupsFirstLoad = route.name === 'groups' && !lifecycleCache.has(view);
  view.classList.toggle('is-resuming', isReturningToOkumalar);
  view.classList.toggle('is-preparing-return', isPreparingGroupsFirstLoad);
  view.classList.remove('is-initial-route-reveal', 'is-staged');
  // Sekme kendi içinde gezindiğinde (ör. Videolar: izleme → akış) görünüm zaten açıktır; sekme girişi
  // efekti (solma + kayma) yeniden oynatılmaz, geçişi sekmenin kendi görünümleri yönetir.
  if (!options.keepVisible) view.classList.remove('visible');
  if (!route.requiresGroup) footerRoot.hidden = true;
  if (view.parentNode !== tabContent) tabContent.appendChild(view);
  activeView = view;
}

async function activatePrivateGroupView(options = {}) {
  const view = await createFragmentView('/fragments/group-header.html', 'okumalar');
  view.dataset.privateGroupAccess = 'true';
  if (activeView && activeView !== view) activeView.remove();
  if (hasInitialTabLoader()) tabContent.appendChild(view);
  else tabContent.replaceChildren(view);
  activeView = view;
  if (options.reveal !== false) await revealRouteContent(view, true);
}

function updateMetadata(route, groupContext) {
  const groupSuffix = groupContext && groupContext.group ? ` · ${groupContext.group.groupName}` : '';
  document.title = groupSuffix ? `RoTaKip${groupSuffix}` : `RoTaKip · ${route.title}`;
  const canonical = document.getElementById('canonicalLink');
  if (canonical) canonical.href = `${window.location.origin}${canonicalPath(route)}`;
}

async function ensureGroupCommon(route, context, data) {
  const groupChanged = Boolean(mountedGroupId && mountedGroupId !== route.groupId);
  if (!mountedGroupId || groupChanged) {
    await mountFragment(overlayRoot, '/fragments/common-overlays.html');
  }
  overlayRoot.hidden = false;
  await loadOkumalarStyles(['group-common.min.css']);
  await loadBundleScripts(GROUP_COMMON_SCRIPTS);
  if (groupChanged) window.resetRoTaKipGroupBootstrap?.(route.groupId);
  mountedGroupId = route.groupId;
  window.__rotakipResolvedGroupContext = context;
  window.initialAllData = data || null;
  window.applyResolvedGroupContext?.(context);
  if (data && window.globalDataStore?.groupId === route.groupId
    && typeof window.globalDataStore.replaceData === 'function') {
    window.globalDataStore.replaceData(route.groupId, data);
  }
  return true;
}

// Önbellekteki okumalar görünümü başka bir gruba geçince yeniden kullanılır; önceki grubun üyeleri/istatistikleri
// yeni veri gelene kadar görünmesin diye grup kartları boşaltılıp gizlenir (okumalar-tab.js iskeletle bekletir).
function clearOkumalarGroupContent(view) {
  view.querySelectorAll('#okumalarRanking, #okumalarStats, #okumalarMessages, .reading-message-panels')
    .forEach(element => { element.hidden = true; });
  view.querySelectorAll([
    '#okumalarRankingList',
    '#okumalarStatsGroup',
    '#okumalarStatsPersonal',
    '#okumalarStatsPersonalMain',
    '.reading-message-panels-content'
  ].join(', ')).forEach(element => element.replaceChildren());
  // Sıralama listesi aynı içeriği yeniden kurmamak için son HTML'ini tutar; boşaltılınca sıfırlanır.
  const rankingList = view.querySelector('#okumalarRankingList');
  if (rankingList) rankingList._markup = null;
}

function resetOkumalarViewForGroup(nextGroupId) {
  if (!mountedGroupId || mountedGroupId === nextGroupId) return;

  window.RoTaKipCetele?.reset(nextGroupId);
  const okumalarView = viewCache.get('okumalar');
  if (okumalarView && !(okumalarView instanceof Promise)) {
    lifecycleCache.delete(okumalarView);
    warmedViews.delete(okumalarView);
    clearOkumalarGroupContent(okumalarView);
  }
  groupWarmups.clear();
}

function stageReadingPrimaryContent() {
  const messagePanels = document.querySelector('.reading-message-panels');
  if (messagePanels) messagePanels.hidden = true;
}

async function prepareReadingPrimaryContent() {
  const tasks = [
    ['okuma mesajları', () => window.renderReadingMessagePanels?.()],
    ['bugün', () => window.renderOkumalarToday?.()]
  ];
  await Promise.allSettled(tasks.map(([label, task]) => Promise.resolve()
    .then(task)
    .catch(error => console.warn(`${label} hazırlanamadı:`, error))));
}

function revealReadingPrimaryContent() {
  const messagePanels = document.querySelector('.reading-message-panels');
  if (messagePanels) {
    messagePanels.hidden = false;
    messagePanels.classList.remove('reading-content-reveal');
  }
}

function replayReadingPrimarySectionReveal(view) {
  if (!view) return;
  // Sayfam kartları (günlük kayıt, Özetim, İstatistiklerim) "görününce yukarı kay" efekti almaz: hepsi bölümle
  // birlikte tek parça gelir (okumalar-tab.js bölüm geçişi). Yalnız mesaj panelleri bu efekti kullanır.
  const messagePanels = view.querySelectorAll('.reading-message-panels-content > *');
  messagePanels.forEach(element => window.replayReadingContentReveal?.(element));
}

async function initializeGroupUi() {
  await loadBundleScripts(GROUP_UI_SCRIPTS);
  if (typeof window.initializeAdminModal === 'function') window.initializeAdminModal();
}

// Bölümlerin ihtiyaç duyduğu arka plan parçaları: Ben ve Grup istatistik paketini, Yönetim yönetim paketini bekler.
const OKUMALAR_SECTION_PARTS = Object.freeze({
  ben: ['statistics'],
  grup: ['statistics'],
  yonetim: ['management']
});
// Bölüm hazır olana kadar yükleyici en çok bu kadar tutulur; yavaş bağlantıda bölüm iskelet kartlarla açılır.
const OKUMALAR_SECTION_WAIT_MS = 1500;

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function runOkumalarBackgroundWork(options = {}) {
  const parts = { statistics: deferred(), management: deferred() };
  const settlePart = (name, promise) => Promise.resolve(promise).finally(() => {
    parts[name].resolve();
    window.dispatchEvent(new CustomEvent('rotakip:okumalar-part-ready', { detail: { part: name } }));
  });
  const run = async () => {
    const loadAssetGroup = (label, assets) => Promise.allSettled([
      loadOkumalarStyles(assets.styles),
      ...assets.scripts.map(fileName => loadBundleScripts([fileName]))
    ]).then(results => {
      results.forEach(result => {
        if (result.status === 'rejected') {
          console.warn(`${label} arka plan paketi yüklenemedi:`, result.reason);
        }
      });
    });
    const statisticsReady = loadAssetGroup('İstatistikler', OKUMALAR_BACKGROUND_ASSETS.statistics);
    const managementReady = loadAssetGroup('Grup yönetimi', OKUMALAR_BACKGROUND_ASSETS.management);
    const groupUiReady = loadAssetGroup('Grup kullanıcı arayüzü', OKUMALAR_BACKGROUND_ASSETS.groupUi);
    const refreshOptions = options.animateRefresh === true ? { animateRefresh: true } : undefined;

    const ensureLongestStreaks = () => {
      const store = window.globalDataStore;
      return store && typeof store.ensureLongestStreaks === 'function'
        ? store.ensureLongestStreaks()
        : Promise.resolve();
    };
    const tasks = [
      ['grup kullanıcı arayüzü', async () => {
        await groupUiReady;
        if (typeof window.initializeAdminModal === 'function') window.initializeAdminModal();
      }],
      ['grup yönetimi', async () => {
        await managementReady;
        if (typeof window.initializeGroupManagement === 'function') {
          return window.initializeGroupManagement();
        }
      }],
      ['liderlik panosu', async () => {
        await statisticsReady;
        await ensureLongestStreaks();
        if (typeof window.loadUserCards === 'function') return window.loadUserCards(refreshOptions);
      }],
      ['aylık takvim', async () => {
        await statisticsReady;
        if (typeof window.loadMonthlyCalendar === 'function') return window.loadMonthlyCalendar(refreshOptions);
      }],
      ['en uzun seri', async () => {
        await statisticsReady;
        await ensureLongestStreaks();
        if (typeof window.renderLongestSeries === 'function') return window.renderLongestSeries(refreshOptions);
      }],
      ['okuma istatistikleri', async () => {
        await statisticsReady;
        if (typeof window.loadReadingStats === 'function') return window.loadReadingStats(refreshOptions);
      }]
    ];
    const running = new Map(tasks.map(([label, task]) => [label, Promise.resolve()
      .then(() => task())
      .catch(error => console.warn(`${label} arka planda hazırlanamadı:`, error))]));
    // Parça, çizimleri de bitince hazır sayılır (bölüm boş görünmesin).
    settlePart('management', running.get('grup yönetimi'));
    settlePart('statistics', Promise.allSettled(['liderlik panosu', 'okuma istatistikleri'].map(label => running.get(label))));
    return Promise.allSettled(running.values()).finally(() => {
      if (typeof window.scheduleOneSignalLoad === 'function') window.scheduleOneSignalLoad();
    });
  };

  const all = new Promise(resolve => {
    const start = () => window.setTimeout(() => resolve(run()), 0);
    if (document.visibilityState === 'visible') window.requestAnimationFrame(start);
    else start();
  });
  return {
    all,
    // Açık bölümün parçaları; en çok `timeoutMs` beklenir.
    waitForSection(section, timeoutMs = OKUMALAR_SECTION_WAIT_MS) {
      const needed = (OKUMALAR_SECTION_PARTS[section] || []).map(name => parts[name].promise);
      if (!needed.length) return Promise.resolve();
      return Promise.race([
        Promise.all(needed),
        new Promise(resolve => window.setTimeout(resolve, timeoutMs))
      ]);
    }
  };
}

// Sekme açılışları yalnızca site yöneticisinin etkinlik kayıtlarında görünür. Sekmelerin kendileri yalnız içlerinde
// açılan bölümleri kaydeder; böylece arka planda hazırlanan sekme "açıldı" sayılmaz. Grup sayfasını group-bootstrap.js kaydeder.
const TAB_VIEW_ACTIONS = Object.freeze({
  sayfam: 'sayfam_görüntüleme',
  // Eylem adı eski kayıtlarla aynı kalsın diye değişmedi (Gruplar sayfası).
  groups: 'ana_sayfa_görüntüleme',
  tesbihat: 'tesbihat_görüntüleme',
  videos: 'videolar_görüntüleme',
  tefekkur: 'tefekkur_görüntüleme',
  // Eylem adı eski kayıtlarla aynı kalsın diye değişmedi (Kitaplık sekmesi açılışı).
  library: 'makaleler_görüntüleme'
});

let loggedTabName = null;

// Tesbihat'tan açılan Tesbihat kitabı Kitaplık okuyucusunda durur ama Tesbihat'ın içeriğidir (tesbihat-utils.js
// `openTesbihatBook`): gidiş gelişte sekme değişmiş sayılmaz.
function activityTabName(route) {
  return route.name === 'library' && history.state?.rotakipTesbihatVakit ? 'tesbihat' : route.name;
}

function logTabView(route) {
  const tabName = activityTabName(route);
  if (tabName === loggedTabName) return;
  loggedTabName = tabName;
  const action = TAB_VIEW_ACTIONS[tabName];
  if (!action) return;
  const payload = JSON.stringify({
    action,
    deviceInfo: {
      userAgent: navigator.userAgent,
      screenWidth: window.screen.width,
      screenHeight: window.screen.height
    }
  });
  (async () => {
    for (const endpoint of ['/api/visit-event', '/api/log-visit']) {
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          keepalive: true
        });
        if (response.ok) return;
      } catch {
        // Reklam engelleyici / ağ hatası: bir sonraki uç noktayı dene.
      }
    }
  })();
}

async function initOkumalarTab() {
  await loadOkumalarStyles(ROUTE_ASSETS.okumalar.styles);
  await loadBundleScripts(ROUTE_ASSETS.okumalar.scripts);
  await window.initializeGroupPage();
  window.RoTaKipOkumalarSections?.init();
  stageReadingPrimaryContent();
  if (typeof window.initializeOkumalarCore === 'function') window.initializeOkumalarCore();
  if (typeof window.initializeDailyGift === 'function') window.initializeDailyGift();
  if (typeof window.setupShareModal === 'function') {
    window.setupShareModal('monthShareModal', 'closeMonthShareModal');
    window.setupShareModal('longestSeriesShareModal', 'closeLongestSeriesShareModal');
    window.setupShareModal('readingStatsShareModal', 'closeReadingStatsShareModal');
  }
  await prepareReadingPrimaryContent();
  revealReadingPrimaryContent();
  const background = runOkumalarBackgroundWork();
  // Yükleyici, açılan bölümün kartları (sıralama, istatistik, yönetim listesi) çizilene kadar kalır; böylece sayfa
  // yarım açılıp altta footer görünmez, kartlar sonradan "çat" diye eklenmez.
  await background.waitForSection(window.RoTaKipOkumalarSections?.active);
  return {
    prepareBeforeReveal: true,
    readyForPrefetch: background.all,
    async resume() {
      window.RoTaKipOkumalarSections?.syncFromUrl();
      window.updateOkumalarHeroMeta?.();
      await prepareReadingPrimaryContent();
      this.readyForPrefetch = runOkumalarBackgroundWork({ animateRefresh: true }).all;
    }
  };
}

async function initGlobalTab(route) {
  const assets = ROUTE_ASSETS[route.name];
  const styleLinks = await loadBundleStyles(assets.styles);
  await loadBundleScripts(assets.scripts);
  const lifecycle = {
    sayfam: window.RoTaKipSayfamTab,
    groups: window.RoTaKipGroupsTab,
    tesbihat: window.RoTaKipTesbihatTab,
    videos: window.RoTaKipVideoTab,
    tefekkur: window.RoTaKipTefekkurTab,
    library: window.RoTaKipArticlesTab
  }[route.name];
  if (lifecycle && typeof lifecycle.init === 'function') await lifecycle.init();
  if (route.name === 'groups') {
    let detachObserver = null;
    const disableStyles = () => styleLinks.forEach(link => { link.disabled = true; });
    return {
      prepareBeforeReveal: false,
      destroy() {
        lifecycle?.destroy?.();
        const view = document.querySelector('.tab-view-groups');
        detachObserver?.disconnect();
        if (!view?.isConnected) {
          disableStyles();
          return;
        }
        detachObserver = new MutationObserver(() => {
          if (view.isConnected) return;
          detachObserver.disconnect();
          detachObserver = null;
          disableStyles();
        });
        detachObserver.observe(document.body, { childList: true, subtree: true });
      },
      async resume() {
        detachObserver?.disconnect();
        detachObserver = null;
        styleLinks.forEach(link => { link.disabled = false; });
        await lifecycle?.resume?.();
      }
    };
  }
  if (lifecycle && typeof lifecycle.resume !== 'function') {
    lifecycle.resume = () => lifecycle.init && lifecycle.init();
  }
  return lifecycle || { destroy() {} };
}

['pointerdown', 'touchmove', 'wheel', 'scroll', 'keydown'].forEach(type => {
  window.addEventListener(type, () => { lastInputAt = window.performance.now(); }, { passive: true, capture: true });
});

// Tarayıcı boşta ve kişi ekrana dokunmuyorken çözülür: hazırlık, açık sayfadaki kaydırmayı takıltmasın.
async function waitForQuiet() {
  const startedAt = window.performance.now();
  await new Promise(resolve => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(resolve, { timeout: WARMUP_IDLE_MAX_MS });
    else window.setTimeout(resolve, 200);
  });
  while (window.performance.now() - lastInputAt < WARMUP_QUIET_MS
    && window.performance.now() - startedAt < WARMUP_QUIET_MAX_MS) {
    await new Promise(resolve => { window.setTimeout(resolve, 150); });
  }
}

// Gizli duran sekmenin yerleşimi hesaplanmaz; ilk dokunuşta yazı tipleri ve yazılar baştan ölçülürken ekran takılırdı.
// Burada bir kez ölçülür: aynı anda açılıp kapandığı için ekrana hiçbir şey çizilmez.
function measureBackgroundView(view) {
  if (view.parentNode !== backgroundViewRoot || measuredViews.has(view)) return;
  measuredViews.add(view);
  const others = Array.from(backgroundViewRoot.children).filter(element => element !== view);
  others.forEach(element => { element.hidden = true; });
  backgroundViewRoot.style.cssText = `position:fixed;top:0;left:0;width:${tabContent.clientWidth}px;visibility:hidden;contain:layout style`;
  backgroundViewRoot.hidden = false;
  void view.offsetHeight;
  backgroundViewRoot.hidden = true;
  others.forEach(element => { element.hidden = false; });
}

function warmGlobalTab(route) {
  if (route.requiresGroup || route.name === 'groups') return Promise.resolve(null);
  const cachedView = viewCache.get(getViewCacheKey(route));
  if (cachedView && !(cachedView instanceof Promise) && lifecycleCache.has(cachedView)) {
    return Promise.resolve(lifecycleCache.get(cachedView));
  }
  if (globalWarmups.has(route.name)) return globalWarmups.get(route.name);

  const warmup = (async () => {
    // Adres hazırlığın başında alınır: sekmeler adresi başlangıçta okur, hazırlık sürerken gezinilirse fark yakalanır.
    const warmUrl = currentUrlKey();
    await loadBundleStyles(ROUTE_ASSETS[route.name].styles);
    const view = await getView(route);
    if (view !== activeView && view.parentNode !== backgroundViewRoot) {
      backgroundViewRoot.appendChild(view);
    }
    const lifecycle = await initGlobalTab(route);
    lifecycleCache.set(view, lifecycle);
    warmedViews.add(view);
    warmedUrls.set(view, warmUrl);
    return lifecycle;
  })().catch(error => {
    globalWarmups.delete(route.name);
    throw error;
  });

  globalWarmups.set(route.name, warmup);
  return warmup;
}

function preloadOkumalarAssets() {
  const groups = [
    { scripts: GROUP_COMMON_SCRIPTS, styles: ['group-common.min.css'] },
    ROUTE_ASSETS.okumalar,
    ...Object.values(OKUMALAR_BACKGROUND_ASSETS)
  ];
  const scripts = new Set(groups.flatMap(group => group.scripts || []));
  const styles = new Set(groups.flatMap(group => group.styles || []));
  return Promise.all([
    ...Array.from(scripts, fileName => preloadBundle(fileName, 'script')),
    ...Array.from(styles, fileName => preloadBundle(fileName, 'style'))
  ]);
}

// Okumalar açılırken grup bağlamı, okuma verisi, görünüm parçaları ve (giriş yapmış üyede) çetele kayıtları
// birbirini beklemeden istenir; navigate() aynı önbelleklenmiş istekleri kullanır.
function warmGroupRoute(route) {
  if (!route?.requiresGroup || !route.groupId) return;
  prefetchGroupData(route.groupId);
  preloadFragment(route.fragment);
  preloadFragment(['/fragments/common-overlays.html', FOOTER_FRAGMENT]);
  // İstatistik ve yönetim paketleri de baştan istenir; bölüm açılırken hazır olurlar.
  preloadOkumalarAssets().catch(() => {});
  const ceteleLoaded = window.RoTaKipCetele?.loaded === true && window.groupid === route.groupId;
  if (ceteleLoaded) return;
  resolveGroupContext(route.groupId)
    .then(context => {
      if (context.isAuthenticated) prefetchCeteleEntries(route.groupId);
    })
    .catch(() => {});
}

function prepareGroupTab(route) {
  if (!route.requiresGroup || !route.groupId) return Promise.resolve(null);
  const cacheKey = getViewCacheKey(route);
  if (groupWarmups.has(cacheKey)) return groupWarmups.get(cacheKey);

  prefetchGroupData(route.groupId);
  const warmup = Promise.all([
    resolveGroupContext(route.groupId),
    getView(route),
    preloadOkumalarAssets(),
    preloadFragment(FOOTER_FRAGMENT)
  ]).then(async ([context, view]) => {
    const data = context.canRead ? await loadGroupData(context) : null;
    return { context, data, view };
  }).catch(error => {
    groupWarmups.delete(cacheKey);
    throw error;
  });

  groupWarmups.set(cacheKey, warmup);
  return warmup;
}

function markPrimaryReady() {
  window.rotakipPrimaryContentReady = true;
  window.dispatchEvent(new Event('rotakip:primary-content-ready'));
}

function revealRouteContent(view, waitForPaint = false) {
  if (!view) return Promise.resolve();
  return new Promise(resolve => {
    window.requestAnimationFrame(() => {
      const entersAfterLeave = Boolean(leavingTab);
      releaseLeavingTab();
      view.classList.remove('is-staged');
      view.classList.add('visible');
      footerRoot.hidden = view.dataset.view !== 'okumalar';
      if (entersAfterLeave && !footerRoot.hidden) footerRoot.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 340, easing: 'ease-out' });
      if (waitForPaint) window.requestAnimationFrame(resolve);
      else resolve();
    });
  });
}

window.waitForRoutePlaceholder = async function waitForRoutePlaceholder() {};

function connectionAllowsPrefetch() {
  const connection = navigator.connection;
  if (!connection) return true;
  return !connection.saveData && !['slow-2g', '2g'].includes(connection.effectiveType);
}

function schedulePrefetch(route) {
  if (!connectionAllowsPrefetch()) return;
  const sequence = navigationSequence;
  const order = WARMUP_ORDER.filter(name => name !== route.name);
  const prepare = async target => {
    if (target.requiresGroup) {
      const rememberedRoute = resolveRoute(getRememberedReadingPath());
      if (!rememberedRoute?.groupId) return;
      await prepareGroupTab(rememberedRoute);
      return;
    }
    if (target.name === 'groups') return;
    await warmGlobalTab(target);
    const view = await getView(target);
    if (view.parentNode !== backgroundViewRoot || measuredViews.has(view)) return;
    await waitForQuiet();
    measureBackgroundView(view);
  };
  const run = async () => {
    await waitForQuiet();
    // Menüdeki marka simgelerinin yazı tipi: ilk sekme değişiminde inerse tarayıcı bütün sayfayı yeniden ölçer.
    document.fonts?.load('400 1em "Font Awesome 7 Brands"').catch(() => {});
    // Dosyalar hep birlikte iner; asıl iş (betiğin çalışması, çizim) birer birer yapılır ki açık sayfa takılmasın.
    order.forEach(name => {
      preloadFragment(ROUTES[name].fragment);
      ROUTE_ASSETS[name].scripts.forEach(fileName => preloadBundle(fileName, 'script').catch(() => {}));
      ROUTE_ASSETS[name].styles.forEach(fileName => preloadBundle(fileName, 'style').catch(() => {}));
    });
    for (const name of order) {
      // Bu arada sekme değiştiyse kalanları yeni sekmenin hazırlığı tamamlar.
      if (sequence !== navigationSequence) return;
      const target = ROUTES[name];
      const work = prepare(target).catch(error => {
        console.warn(`${target.title} arka planda hazırlanamadı:`, error);
      });
      await Promise.race([work, new Promise(resolve => { window.setTimeout(resolve, WARMUP_STEP_MAX_MS); })]);
      await waitForQuiet();
    }
  };
  run();
}

// /tesbihat?vakit=… (ana ekran kısayolu, bildirim, araç, paylaşılan bağlantı) Kitaplık'taki Tesbihat kitabını açar.
// Hedef, Tesbihat arkada hazırlanarak bulunur: ne Tesbihat ana görünümü ne Kitaplık araya girer. Kitap açılamıyorsa
// (internetsiz ve indirilmemiş, vakitler yok) null döner; adresi Tesbihat sekmesi kendisi gösterir.
async function resolveTesbihatBook(url) {
  try {
    const tab = await warmGlobalTab(ROUTES.tesbihat);
    return await tab?.bookTarget?.(url.searchParams.get('vakit')) || null;
  } catch (error) {
    console.warn('Tesbihat kitabı hazırlanamadı:', error);
    return null;
  }
}

// Tesbihat'tan açılan kitapta alt menüde Tesbihat seçili kalır; okuyucu gelene kadar Kitaplık seçilmiş görünmez.
function navigationRoute(route) {
  return activityTabName(route) === 'tesbihat' ? ROUTES.tesbihat : route;
}

async function navigate(url, options = {}) {
  const redirectedPath = legacyRedirectPath(url.pathname, url.search);
  if (redirectedPath) {
    url = new URL(redirectedPath, window.location.origin);
    // Geçmişteki eski adrese dönüldüyse (popstate) adres çubuğu da yeni adrese çekilir.
    if (options.fromPopState) history.replaceState(history.state, '', redirectedPath);
  }
  // Girişsizken (paylaşılan tek içerik dışında) gezinme yerine giriş kapısı açılır (shared/auth-gate.js).
  if (activeView !== null && window.RoTaKipAuthGate && await window.RoTaKipAuthGate.blocksNavigation(url)) {
    const currentRoute = resolveRoute(window.location.pathname);
    if (currentRoute) configureNavigation(currentRoute, target => navigate(target));
    return;
  }
  const sequence = ++navigationSequence;
  keepInitialTabLoaderVisible();
  removeRouteTransitionLoader();
  // Önceki gezinmeden kalan hata paneli (ör. internetsizken Okumalar) başka sekmeye geçince kalmasın.
  tabContent.querySelector(':scope > .route-error')?.remove();
  const previousRouteName = activeRouteName;
  const isInitialNavigation = activeView === null;
  const route = resolveRoute(url.pathname);
  if (!route) {
    window.location.assign(url.href);
    return;
  }
  if (route.path === ROUTES.tesbihat.path && url.searchParams.has('vakit')) {
    // Geri tuşu kitaptan Tesbihat'a döner: kitabın altındaki geçmiş kaydı /tesbihat olur.
    if (options.fromPopState) history.replaceState(history.state, '', route.path);
    const book = await resolveTesbihatBook(url);
    if (sequence !== navigationSequence) return;
    if (book) {
      if (!options.fromPopState) history.pushState({}, '', route.path);
      await navigate(new URL(book.path, window.location.origin), { historyState: book.historyState });
      return;
    }
    if (options.fromPopState) history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }
  const leavesMountedGroup = Boolean(mountedGroupId)
    && (!route.requiresGroup || route.groupId !== mountedGroupId);
  if (leavesMountedGroup) window.invalidateRoTaKipGroupCache(mountedGroupId);
  if (route.requiresGroup) resetOkumalarViewForGroup(route.groupId);
  warmGroupRoute(route);
  setScrollToTopEnabled(route.requiresGroup);
  if (route.name === 'okumalar' && previousRouteName && previousRouteName !== 'okumalar') groupOriginRouteName = previousRouteName;
  if (!options.fromPopState) history.pushState(options.historyState || {}, '', `${url.pathname}${url.search}${url.hash}`);
  if (route.name === 'groups') rememberReadingPath(canonicalPath(route));
  // Yükleme bitmeden başka sekmeye geçilse de Sayfam'a dönüş doğru sayfayı açsın; grup, okunabildiği anlaşılınca yazılır.
  if (route.name === 'sayfam' || route.name === 'groups') rememberSayfamTabPath(route.path);
  const targetWasReady = hasReadyCachedView(route);
  const useFullScreenLoader = routeUsesFullScreenLoader(route)
    && !targetWasReady;
  const useInitialTabLoader = hasInitialTabLoader();
  const useOkumalarTransitionLoader = !useInitialTabLoader
    && !isInitialNavigation
    && route.name === 'okumalar';
  const useGroupsTransitionLoader = !useInitialTabLoader
    && !isInitialNavigation
    && route.name === 'groups';
  // Başka sekmeye geçiş: eski sayfa solarken yenisi hazırlanır. Sekme içi gezinmeyi sekmenin kendi görünümleri canlandırır.
  const changesTab = !useInitialTabLoader && !isInitialNavigation && activeView.dataset.view !== route.name;
  if (!changesTab) releaseLeavingTab();
  let revealAfterLifecycle = useFullScreenLoader
    || useInitialTabLoader
    || useOkumalarTransitionLoader
    || useGroupsTransitionLoader;
  configureNavigation(navigationRoute(route), target => navigate(target));
  // Geri/ileri tuşunda eski sayfa solmadan kalkar: tarayıcı kaldığı konumu hemen geri yükler, konum eski sayfaya uygulanmasın.
  const leaving = changesTab && !options.fromPopState ? leaveActiveTab() : null;
  if (leaving && (useOkumalarTransitionLoader || useGroupsTransitionLoader)) {
    await leaving.finished;
    if (sequence !== navigationSequence) return;
  }
  let transitionLoader = useOkumalarTransitionLoader || useGroupsTransitionLoader
    ? showRouteTransitionLoader(
      useGroupsTransitionLoader ? 'Gruplar hazırlanıyor' : 'Okumalar hazırlanıyor',
      { minimumVisibleMs: targetWasReady ? 0 : ROUTE_TRANSITION_MIN_VISIBLE_MS }
    )
    : null;
  let crossfadeLoader = false;
  if (useFullScreenLoader) showStatus();
  else await hideStatus();
  // Eski sekme ekrandan kalkarken bırakılır: solarken başa sıçramaz, içeriği boşalmaz.
  let currentTabReleased = false;
  const releaseCurrentTab = () => {
    currentTabReleased = true;
    const deferScrollReset = options.fromPopState && activeLifecycle?.deferScrollReset === true;
    if (activeLifecycle && typeof activeLifecycle.destroy === 'function') activeLifecycle.destroy();
    activeLifecycle = null;
    if (route.requiresGroup) setOkumalarStylesEnabled(true);
    if (!deferScrollReset) resetRouteScroll();
  };

  if (!leaving) releaseCurrentTab();

  try {
    if (!route.requiresGroup && !isInitialNavigation && !hasReadyCachedView(route)) {
      await leaving?.started;
      const slowTimer = changesTab && !transitionLoader ? window.setTimeout(() => {
        if (sequence !== navigationSequence) return;
        transitionLoader = showRouteTransitionLoader(`${route.title} hazırlanıyor`);
        crossfadeLoader = true;
        revealAfterLifecycle = true;
      }, SLOW_TAB_LOADER_MS) : 0;
      try {
        await warmGlobalTab(route);
      } finally {
        window.clearTimeout(slowTimer);
      }
      if (sequence !== navigationSequence) return;
    }
    if (leaving) {
      await leaving.finished;
      if (sequence !== navigationSequence) return;
      releaseCurrentTab();
    }
    let groupContext = null;
    let groupViewPrepared = false;
    // Aynı sekme içinde gezilirken (keepVisibleInTab bildiren sekmeler) görünüm gizlenip yeniden açılmaz.
    let keepVisible = false;
    if (route.requiresGroup) {
      const criticalScripts = [...GROUP_COMMON_SCRIPTS, ...ROUTE_ASSETS[route.name].scripts];
      const criticalStyles = ['group-common.min.css', ...ROUTE_ASSETS[route.name].styles];
      const viewPromise = getView(route);
      const [resolvedContext, criticalStyleLinks, preparedView] = await Promise.all([
        resolveGroupContext(route.groupId),
        loadOkumalarStyles(criticalStyles),
        viewPromise,
        ensureFooter(),
        Promise.all(criticalScripts.map(fileName => preloadBundle(fileName, 'script')))
      ]);
      if (sequence !== navigationSequence) return;
      await waitForStyleApplication(criticalStyleLinks);
      if (sequence !== navigationSequence) return;
      groupContext = resolvedContext;
      updateMetadata(route, groupContext);

      await activateView(route, preparedView);
      if (sequence !== navigationSequence) return;
      const deferOkumalarResumeReveal = route.name === 'okumalar'
        && lifecycleCache.has(activeView)
        && !warmedViews.has(activeView);
      if (!deferOkumalarResumeReveal && !revealAfterLifecycle) {
        await revealRouteContent(activeView, true);
      }
      groupViewPrepared = true;

      if (!groupContext.canRead) {
        await ensureGroupCommon(route, groupContext, null);
        await activatePrivateGroupView({ reveal: !revealAfterLifecycle });
        await initializeGroupUi();
        await window.initializeGroupPage();
        await hideStatus();
        if (revealAfterLifecycle) {
          await revealRouteAfterLoader(activeView, { useInitialTabLoader, transitionLoader, sequence });
        }
        return;
      }

      rememberReadingPath(canonicalPath(route));
      rememberSayfamTabPath(canonicalPath(route));

      const data = await loadGroupData(groupContext);
      if (sequence !== navigationSequence) return;
      await ensureGroupCommon(route, groupContext, data);
    } else {
      overlayRoot.hidden = true;
      updateMetadata(route, null);
    }

    if (!groupViewPrepared) {
      const routeStyleLinks = await loadBundleStyles(ROUTE_ASSETS[route.name].styles);
      if (route.name === 'groups') {
        routeStyleLinks.forEach(link => { link.disabled = false; });
      }
      if (sequence !== navigationSequence) return;
      keepVisible = !isInitialNavigation
        && previousRouteName === route.name
        && Boolean(activeView?.classList.contains('visible'))
        && lifecycleCache.get(activeView)?.keepVisibleInTab === true;
      await activateView(route, null, { keepVisible });
      if (sequence !== navigationSequence) return;
      activeView.classList.toggle('is-initial-route-reveal', isInitialNavigation);
      setOkumalarStylesEnabled(false);
    }
    // Sekmenin içindeki bölüm kaydından önce yazılsın diye içerik hazırlanmadan kaydedilir.
    logTabView(route);
    const hasCachedLifecycle = lifecycleCache.has(activeView);
    if (hasCachedLifecycle) activeLifecycle = lifecycleCache.get(activeView);
    const isFirstWarmActivation = warmedViews.delete(activeView) && warmedUrls.get(activeView) === currentUrlKey();
    warmedUrls.delete(activeView);
    const resumeBeforeReveal = hasCachedLifecycle
      && !isFirstWarmActivation
      && activeLifecycle?.prepareBeforeReveal === true
      && typeof activeLifecycle.resume === 'function';
    if (resumeBeforeReveal) {
      if (!keepVisible) activeView.classList.add('is-preparing-return');
      await activeLifecycle.resume();
      if (sequence !== navigationSequence) {
        activeView.classList.remove('is-preparing-return');
        return;
      }
    }
    // Yeni sekme görünmeden çizilir; giriş, ağır ilk kare bittikten sonra başlar (yoksa solma o karede geçip gider).
    if (changesTab && !revealAfterLifecycle && !route.requiresGroup) {
      activeView.classList.remove('is-preparing-return');
      activeView.classList.add('is-staged');
      await waitForSteadyFrames(TAB_STEADY_FRAMES);
      if (sequence !== navigationSequence) return;
    }
    if (!revealAfterLifecycle && !activeView.classList.contains('visible')) {
      await revealRouteContent(activeView, !resumeBeforeReveal);
    }

    if (resumeBeforeReveal) {
      activeView.classList.remove('is-preparing-return');
      if (sequence !== navigationSequence) return;
    }

    if (hasCachedLifecycle) {
      if (!isFirstWarmActivation && !resumeBeforeReveal && activeLifecycle && typeof activeLifecycle.resume === 'function') {
        await activeLifecycle.resume();
      }
    } else {
      activeLifecycle = route.name === 'okumalar'
        ? await initOkumalarTab()
        : await initGlobalTab(route);
      lifecycleCache.set(activeView, activeLifecycle);
    }
    if (route.name === 'groups') activeView.classList.remove('is-preparing-return');
    await hideStatus();
    if (sequence !== navigationSequence) return;
    activeRouteName = route.name;
    rememberLastTabPath(canonicalPath(route));
    if (revealAfterLifecycle) {
      // Grup sayfası açılırken açık bölümün kartları sırayla belirir; efekt görünüm görünür olmadan kurulur ki
      // kartlar bir kare tam görünüp sonra gizlenmesin.
      const beforeReveal = route.name === 'okumalar'
        ? () => window.RoTaKipOkumalarSections?.cascade?.()
        : undefined;
      await revealRouteAfterLoader(activeView, { useInitialTabLoader, transitionLoader, crossfadeLoader, sequence, beforeReveal });
    }
    window.revealPendingReadingMessagePanels?.(activeView);
    if (route.name === 'okumalar') {
      replayReadingPrimarySectionReveal(activeView);
    }
    tabContent.focus({ preventScroll: true });
    markPrimaryReady();
    if (activeLifecycle?.readyForPrefetch && typeof activeLifecycle.readyForPrefetch.finally === 'function') {
      activeLifecycle.readyForPrefetch.finally(() => {
        if (sequence === navigationSequence) schedulePrefetch(route);
      });
    } else {
      schedulePrefetch(route);
    }
  } catch (error) {
    if (sequence !== navigationSequence) return;
    console.error('Route yükleme hatası:', error);
    releaseLeavingTab();
    if (!currentTabReleased) releaseCurrentTab();
    await hideStatus();
    await hideInitialTabLoader(sequence);
    removeRouteTransitionLoader(transitionLoader);
    renderError(error);
  }
}

// Aynı grubun Okumalar görünümünde yalnızca ?bolum değişiyorsa sekme yeniden kurulmaz;
// bölüm geçişini okumalar-tab.js (RoTaKipOkumalarSections) yapar.
function isSameOkumalarView(url) {
  if (activeRouteName !== 'okumalar' || !activeView?.isConnected) return false;
  if (activeView.dataset.privateGroupAccess === 'true') return false;
  const route = resolveRoute(url.pathname);
  return route?.name === 'okumalar'
    && route.groupId === mountedGroupId
    && Boolean(window.RoTaKipOkumalarSections);
}

// `historyState`: yeni geçmiş kaydına yazılır (ör. Tesbihat'tan açılan kitapta geri okunun Tesbihat'a dönmesi için).
window.navigateRoTaKip = (path, { historyState } = {}) => {
  const url = new URL(path, window.location.origin);
  if (isSameOkumalarView(url)) return window.RoTaKipOkumalarSections.navigate(url);
  return navigate(url, { historyState });
};
// Sekmeyi açmadan arka planda hazırlar (ör. Kitaplık okuyucusundaki "Dinle" Tefekkür'ün oynatıcısını kullanır).
window.prepareRoTaKipTab = name => warmGlobalTab(ROUTES[name]);
window.refreshRoTaKipRoute = () => navigate(new URL(window.location.href), { fromPopState: true });

// Uygulama kitap kısayoluyla sıfırdan açıldıysa kitabın altına Kitaplık kaydı konur: geri tuşu uygulamadan çıkmaz,
// Kitaplık'a döner. Sayfa yenilenince (geçmiş kaydının durumu doludur) ve web sitesinde yapılmaz.
function placeLibraryUnderBook() {
  if (!isNativeApp() || history.state !== null) return;
  const { pathname, search, hash } = window.location;
  if (resolveRoute(pathname)?.name !== 'library' || !new URLSearchParams(search).has('kitap')) return;
  history.replaceState({}, '', ROUTES.library.path);
  history.pushState({ rotakipArticles: true }, '', `${pathname}${search}${hash}`);
}

async function start() {
  const expectsGate = document.documentElement.classList.contains('auth-pending');
  initializeConnectivityMonitor();
  const redirectedPath = legacyRedirectPath(window.location.pathname, window.location.search);
  if (redirectedPath) history.replaceState(history.state, '', redirectedPath);
  placeLibraryUnderBook();
  const route = resolveRoute(window.location.pathname);
  if (!route) {
    window.location.assign('/');
    return;
  }
  // Alt menü ikonları ortak betikleri beklemeden belirir.
  initializeNavigationIcons();
  // Grup istekleri ve sekme parçaları shell hazırlığını beklemeden başlar.
  warmGroupRoute(route);
  await Promise.all([
    loadAssetManifest().then(() => loadBundleScripts(COMMON_SCRIPTS)),
    ensureShellFragments()
  ]);
  if (typeof window.initializeCookieConsent === 'function') window.initializeCookieConsent();
  configureNavigation(route, target => navigate(target));
  window.addEventListener('popstate', event => {
    // Panelin geçmiş kaydından çıkarken navigate() okuyucuyu söküp sayfayı başa kaydırmamalı.
    if (window.RoTaKipLibraryBooks?.consumeSheetPopState?.()) {
      event.stopImmediatePropagation();
      return;
    }
    const url = new URL(window.location.href);
    if (activeLifecycle?.deferScrollReset && history.scrollRestoration === 'auto') {
      // Tarayıcı eski konumu hâlâ açık olan sayfaya uygulamasın.
      history.scrollRestoration = 'manual';
      window.setTimeout(() => { history.scrollRestoration = 'auto'; }, 0);
    }
    if (isSameOkumalarView(url)) {
      window.RoTaKipOkumalarSections.syncFromUrl();
      return;
    }
    navigate(url, { fromPopState: true });
  });
  // Çıkış yapılınca ya da başka hesaba geçilince önceki kişinin açık grubu hatırlanmaz.
  window.addEventListener('rotakip:account-changed', event => {
    if (event.detail?.switched && event.detail.previousId) rememberSayfamTabPath('/sayfam');
  });
  // Oturum yoksa önce giriş kapısı belirir, sayfa ondan sonra arkada hazırlanır (ikisi aynı anda olursa geçiş takılır).
  const gateCheck = window.RoTaKipAuthGate?.checkCurrentPage();
  if (expectsGate) {
    await Promise.race([gateCheck, new Promise(resolve => { window.setTimeout(resolve, GATE_WAIT_TIMEOUT_MS); })]);
  }
  await navigate(new URL(window.location.href), { fromPopState: true });
}

start().catch(async error => {
  console.error('RoTaKip shell başlatılamadı:', error);
  await hideStatus();
  renderError(error);
});
