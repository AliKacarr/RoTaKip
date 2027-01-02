/*
 * Okumalar bölüm sekmeleri: /grup/:id/?bolum=ben|grup|yonetim
 * Eski adresler: ?bolum=bugun Ben bölümünü, ?bolum=tablo|istatistik|siralama Grup bölümünü açar.
 * Bölüm geçişleri history.pushState ile yapılır; shell-router aynı grup içindeki
 * popstate olaylarını sekmeyi yeniden kurmadan RoTaKipOkumalarSections.syncFromUrl()'e iletir.
 */
(function initializeOkumalarSections() {
  const SECTIONS = ['ben', 'grup', 'yonetim'];
  const LEGACY_SECTIONS = { bugun: 'ben', tablo: 'grup', istatistik: 'grup', siralama: 'grup' };
  const DEFAULT_SECTION = 'ben';
  let activeSection = null;
  let bound = false;
  let renderTimer = 0;
  const renderedSections = new Set();
  // Kartların sırayla belirmesi: her kart bir öncekinden CASCADE_STEP_MS sonra başlar (en geç CASCADE_MAX_DELAY_MS).
  const CASCADE_STEP_MS = 70;
  const CASCADE_MAX_DELAY_MS = 560;
  const CASCADE_ANIMATION_MS = 520;
  const CASCADE_WINDOW_MS = CASCADE_MAX_DELAY_MS + CASCADE_ANIMATION_MS + 80;
  const CASCADE_BLOCKS = '.ok-announce-banner, .ok-card, .ok-ranking-titlebar, .ok-ranking-head';

  function isAdmin() {
    return typeof LocalStorageManager !== 'undefined' && LocalStorageManager.isAdmin();
  }

  // Giriş yapmamış (misafir) ziyaretçi yalnız Grup bölümünü görür; sekme şeridi gizlenir.
  function isGuest() {
    return typeof LocalStorageManager === 'undefined' || !LocalStorageManager.getCurrentUserInfo();
  }

  function sectionFromUrl(url = new URL(window.location.href)) {
    if (isGuest()) return 'grup';
    const raw = String(url.searchParams.get('bolum') || '').toLocaleLowerCase('tr-TR');
    const requested = LEGACY_SECTIONS[raw] || raw;
    if (!SECTIONS.includes(requested)) return DEFAULT_SECTION;
    if (requested === 'yonetim' && !isAdmin()) return DEFAULT_SECTION;
    return requested;
  }

  function urlForSection(section) {
    const url = new URL(window.location.href);
    if (section === DEFAULT_SECTION) url.searchParams.delete('bolum');
    else url.searchParams.set('bolum', section);
    return url;
  }

  function tabs() {
    return Array.from(document.querySelectorAll('.okumalar-section-tab'));
  }

  function refreshAccess() {
    const guest = isGuest();
    const nav = document.getElementById('okumalarSections');
    const wasHidden = Boolean(nav && nav.hidden);
    if (nav) nav.hidden = guest;
    // Yönetim sekmesi, gösterge konumlanmadan önce açılır; yoksa şerit sonradan genişler ve gösterge kayarak yeniden boyutlanır.
    const adminTab = document.getElementById('okumalarTabYonetim');
    if (adminTab) adminTab.hidden = !isAdmin();
    if (guest && activeSection && activeSection !== 'grup') apply('grup', { keepScroll: true, scrollTab: false });
    // Misafir giriş yapınca Grup'tan Ben'e geçilir; adres de buna göre güncellenir.
    else if (!guest && wasHidden) open(DEFAULT_SECTION, { replace: true, keepScroll: true, scrollTab: false });
    const inviteButton = document.getElementById('okumalarInviteButton');
    // Davet yalnız yöneticiler içindir.
    if (inviteButton) inviteButton.hidden = !isAdmin();
    // Grup bilgilerini düzenleme kalemi de yalnız yöneticide görünür.
    const editButton = document.getElementById('okumalarEditButton');
    if (editButton) editButton.hidden = !isAdmin();
    if (activeSection === 'yonetim' && !isAdmin()) apply(DEFAULT_SECTION);
  }

  function keepTabsInView() {
    const nav = document.getElementById('okumalarSections');
    if (!nav) return;
    // Sekme şeridi sticky olduğu için kaydırılınca getBoundingClientRect().top hep 0 kalır; doğal konumu
    // ölçmek için şerit anlığına sabitlenmeden çıkarılır (aynı görevde, çizim olmaz).
    const previous = nav.style.position;
    nav.style.position = 'relative';
    const naturalTop = nav.getBoundingClientRect().top + window.scrollY;
    nav.style.position = previous;
    // Kullanıcı kapağın altına inmişse yeni bölüm sekmelerin hemen altından başlar (kısa bölümde sayfa
    // dibine yapışmaz).
    if (window.scrollY > naturalTop) window.scrollTo({ top: naturalTop, left: 0, behavior: 'auto' });
  }

  // Grup'un çizimi kodlar yüklüyken başlatıldıysa, iskelet kalkarken bir daha başlatılmaz (sıralama ve mesajlar
  // ikinci kez çizilince profil resimleri iki kez parlıyordu).
  const groupRenderStarted = { value: false };

  function onSectionShown(section) {
    if (section === 'grup') {
      groupRenderStarted.value = typeof window.renderOkumalarRanking === 'function'
        && typeof window.renderOkumalarStats === 'function';
      window.renderOkumalarRanking?.();
      // Misafire yalnız sıralama kartı çizilir; istatistik ve mesajlar giriş yapınca yüklenir.
      if (!isGuest()) {
        window.renderOkumalarStats?.();
        void window.renderReadingMessagePanels?.();
      }
    }
    if (section === 'yonetim') {
      window.renderOkumalarTrackingSettings?.();
      window.renderOkumalarManage?.();
    }
    if (section === 'ben') {
      window.renderOkumalarToday?.();
      window.renderOkumalarStats?.();
    }
  }

  // Seçili sekmenin arkasındaki kayan gösterge. Sekme şeridi gizliyken (ölçü yok) gösterge kapanır ve
  // seçili sekme kendi zeminini kullanır; ilk konumlandırma geçişsizdir, sonrakiler kayarak olur.
  // options.snap: ölçü değişimi (şerit görünür oldu, sekme eklendi, yazı tipi yüklendi) göstergeyi kaydırmadan yerine koyar;
  // yalnız sekme seçimi değişince gösterge kayar.
  function positionIndicator(options = {}) {
    const track = document.querySelector('.okumalar-sections-track');
    if (!track) return;
    const tab = track.querySelector('.okumalar-section-tab.is-active');
    if (!tab || tab.hidden || !tab.offsetWidth) {
      track.classList.remove('has-indicator', 'is-animated');
      return;
    }
    const snap = options.snap === true && track.classList.contains('is-animated');
    if (snap) track.classList.remove('is-animated');
    track.style.setProperty('--ok-tab-x', `${tab.offsetLeft}px`);
    track.style.setProperty('--ok-tab-w', `${tab.offsetWidth}px`);
    if (snap) {
      void track.offsetWidth;
      track.classList.add('is-animated');
    }
    if (track.classList.contains('has-indicator')) return;
    track.classList.add('has-indicator');
    window.requestAnimationFrame(() => {
      if (track.classList.contains('has-indicator')) track.classList.add('is-animated');
    });
  }

  function prefersReducedMotion() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  // ---- Kartların sırayla belirmesi -------------------------------------------
  // Bölüm açılınca (ilk yükleme, sekme geçişi, kodu sonradan gelen bölüm) ekrandaki kartlar yukarıdan aşağı,
  // aynı satırdakiler soldan sağa sırayla, yerinde solarak (kaymadan) belirir. Sıralama/istatistik kartları bir kare sonra çizildiği ya da
  // yeniden kurulduğu için pencere açıkken bölüme eklenen kartlar da izlenir ve geçen süre düşülerek kendi
  // sıralarına oturtulur; ekranın altında kalan kartlar beklemeden yerinde durur.
  let cascade = null;

  function cascadeBlocks(panel) {
    const viewportBottom = window.innerHeight || document.documentElement.clientHeight;
    return Array.from(panel.querySelectorAll(CASCADE_BLOCKS))
      .filter(element => {
        if (element.closest('.ok-skeleton')) return false;
        const outer = element.parentElement?.closest(CASCADE_BLOCKS);
        return !outer || !panel.contains(outer);
      })
      .map(element => ({ element, rect: element.getBoundingClientRect() }))
      .filter(({ rect }) => rect.height > 0 && rect.bottom > 0 && rect.top < viewportBottom)
      .sort((a, b) => (Math.round(a.rect.top) - Math.round(b.rect.top)) || (a.rect.left - b.rect.left))
      .map(({ element }) => element);
  }

  function clearCascadeClass(element) {
    element.classList.remove('ok-cascade-in');
    element.style.removeProperty('--ok-cascade-delay');
  }

  // Kartın kendi efekti bitince (ya da kart gizlenip efekt iptal olunca) sınıf kaldırılır; içteki öğelerin
  // animasyon olayları kabarcıklanarak geldiği için yalnız kartın kendisininki sayılır.
  function onCascadeEnd(event) {
    if (event.target === event.currentTarget) clearCascadeClass(event.currentTarget);
  }

  function assignCascade(state) {
    if (cascade !== state || !state.panel.isConnected || state.panel.hidden) return;
    const elapsed = performance.now() - state.start;
    cascadeBlocks(state.panel).forEach((element, index) => {
      if (state.assigned.has(element)) return;
      state.assigned.add(element);
      const delay = Math.max(0, Math.min(index * CASCADE_STEP_MS, CASCADE_MAX_DELAY_MS) - elapsed);
      element.style.setProperty('--ok-cascade-delay', `${Math.round(delay)}ms`);
      element.classList.add('ok-cascade-in');
      element.addEventListener('animationend', onCascadeEnd);
      element.addEventListener('animationcancel', onCascadeEnd);
    });
  }

  // Pencereyi kapatır: yeni eklenen kartlar artık beklemeden görünür, oynayan efektler kendiliğinden biter.
  function finishCascade(state) {
    state.observer?.disconnect();
    window.clearTimeout(state.timer);
    if (cascade === state) cascade = null;
  }

  // Ben'de istatistikler beklenirken de ekranda duran kartlar; bekleme bitince yeniden solup açılmaz.
  function cardsShownWhilePending(panel) {
    return Array.from(panel.querySelectorAll('#okumalarAnnouncementBanner, #okumalarEntry, #okumalarMine'))
      .flatMap(card => [card, ...card.querySelectorAll(CASCADE_BLOCKS)]);
  }

  // `shown`: zaten ekranda olan, efekte katılmayacak kartlar.
  function startCascade(panel, shown = []) {
    if (cascade) finishCascade(cascade);
    if (!panel || panel.hidden || prefersReducedMotion()) return;
    // Aynı kartta efekt baştan oynasın diye önceki sınıflar kaldırılıp tarayıcıya uygulatılır.
    const assigned = new Set(shown);
    panel.querySelectorAll('.ok-cascade-in').forEach(element => {
      if (!assigned.has(element)) clearCascadeClass(element);
    });
    void panel.offsetWidth;
    const state = { panel, start: performance.now(), assigned, observer: null, timer: 0 };
    cascade = state;
    assignCascade(state);
    if (typeof MutationObserver === 'function') {
      // Gözlemci mikro görevde çalışır: yeni kart ilk kez çizilmeden önce gizlenir, bir kare görünüp kaybolmaz.
      state.observer = new MutationObserver(() => assignCascade(state));
      state.observer.observe(panel, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'style'] });
    }
    state.timer = window.setTimeout(() => finishCascade(state), CASCADE_WINDOW_MS);
  }

  // ---- Bölüm hazırlığı (iskelet kartlar) ------------------------------------
  // Sıralama/istatistik ve yönetim kodları arka planda gelir. Kodu henüz gelmemiş bölüm boş ya da yarım görünmesin
  // (altında footer belirmesin) diye yerine iskelet kartlar konur; kod gelince bölüm tek parça, yumuşakça açılır.
  // Grup: kod yüklenmiş olması yetmez; sıralama ve istatistik kartları bölüm gizliyken çizilmez (ertelenir), bu yüzden
  // gerçekten çizilmiş olmaları beklenir. Yoksa bölüm açılırken yalnız çabuk gelen "Grup mesajları" ya da footer görünür.
  function groupSectionRendered() {
    if (document.getElementById('okumalarRanking')?.hidden !== false) return false;
    return isGuest() || document.getElementById('okumalarStats')?.hidden === false;
  }

  // Veri gelmez ya da çizim hata verirse iskelet sonsuza dek kalmasın: bu süreden sonra bölüm hazır sayılır.
  const PENDING_MAX_MS = 5000;
  const pendingTimers = new Map();
  const releasedSections = new Set();

  const SECTION_READY = {
    ben: () => typeof window.renderOkumalarStats === 'function',
    grup: () => typeof window.renderOkumalarRanking === 'function'
      && typeof window.renderOkumalarStats === 'function'
      && groupSectionRendered(),
    yonetim: () => document.querySelector('.main-area.ok-manage')?.dataset.managementBound === 'true'
  };

  function watchPending(section) {
    if (pendingTimers.has(section)) return;
    pendingTimers.set(section, window.setTimeout(() => {
      pendingTimers.delete(section);
      releasedSections.add(section);
      syncPending();
    }, PENDING_MAX_MS));
  }

  function clearPendingWatch(section) {
    window.clearTimeout(pendingTimers.get(section));
    pendingTimers.delete(section);
    releasedSections.delete(section);
  }

  // Yeni görünüm/grup kurulurken eski süre sayaçları ve "beklemeden açıl" izinleri silinir.
  function clearAllPendingWatches() {
    pendingTimers.forEach(timer => window.clearTimeout(timer));
    pendingTimers.clear();
    releasedSections.clear();
  }

  // Bölümün kartları gerçekten çizilmiş mi (süre dolduğu için iskeletsiz açılmış olması sayılmaz).
  function sectionSettled(section) {
    return SECTION_READY[section] ? SECTION_READY[section]() : true;
  }

  // Boş kart: gerçek kartın boyunda ve renginde, hareketsiz.
  const emptyCard = height => `<div class="ok-card" style="height: ${Math.round(height)}px"></div>`;

  // Grup verisi kartlardan önce gelir: sıralama kartının boyu üye sayısından bilinir (satır 64,5px + başlık 71px).
  function groupSkeleton() {
    const store = window.globalDataStore;
    const count = store && store.groupId === window.groupid ? store.getUsers().length : 0;
    const rows = Math.min(12, Math.max(1, count || 5));
    if (isGuest()) return emptyCard(200) + emptyCard(71 + rows * 64.5);
    return `<span class="ok-skel-title"></span><span class="ok-skel-segment"></span>${emptyCard(71 + rows * 64.5)}${emptyCard(180)}`;
  }

  const SKELETONS = {
    ben: () => emptyCard(312),
    grup: groupSkeleton,
    // Alışkanlık ayarları (satır 64,5px + başlık ve düğme 180px), yönetim satırları, üyeler.
    yonetim: () => emptyCard(180 + (window.RoTaKipCetele?.activeFields().length || 1) * 64.5) + emptyCard(501) + emptyCard(146)
  };

  function ensureSkeleton(panel, section) {
    const host = section === 'ben' ? panel.querySelector('.ok-today-side') : panel;
    if (!host) return;
    host.querySelector(':scope > .ok-skeleton.is-leaving')?.remove();
    if (host.querySelector(':scope > .ok-skeleton')) return;
    const skeleton = document.createElement('div');
    skeleton.className = 'ok-skeleton';
    skeleton.setAttribute('aria-hidden', 'true');
    skeleton.innerHTML = SKELETONS[section]();
    // Ben'de gerçek kartların önünde durur: onlar altına çizilince yeri kaymaz.
    host.insertBefore(skeleton, section === 'ben' ? host.querySelector(':scope > .ok-stats-view') : null);
  }

  // İskelet bölüm açılırken, kartların altından solarak çekilir; hiç görünmediyse (çabuk açılış) hemen kaldırılır.
  // Bölüm daha `is-pending` iken çağrılır: durduğu yer ölçülüp orada sabitlenir.
  function dismissSkeleton(panel) {
    const skeleton = panel.querySelector('.ok-skeleton');
    if (!skeleton) return;
    const seen = !panel.hidden && !prefersReducedMotion() && Number(getComputedStyle(skeleton).opacity) > 0.05;
    if (!seen) {
      skeleton.remove();
      return;
    }
    Object.assign(skeleton.style, { top: `${skeleton.offsetTop}px`, left: `${skeleton.offsetLeft}px`, width: `${skeleton.offsetWidth}px` });
    skeleton.classList.add('is-leaving');
    skeleton.addEventListener('animationend', () => skeleton.remove(), { once: true });
  }

  // Bölümlerin bekleme durumunu günceller; açık bölüm şimdi hazır olduysa çizip kartlarını sırayla gösterir.
  function syncPending() {
    document.querySelectorAll('.okumalar-bolum').forEach(panel => {
      const section = panel.dataset.okumalarBolum;
      const settled = sectionSettled(section);
      const ready = settled || releasedSections.has(section);
      const wasPending = panel.classList.contains('is-pending');
      if (!ready) {
        ensureSkeleton(panel, section);
        panel.classList.add('is-pending');
        panel.setAttribute('aria-busy', 'true');
        if (section === activeSection) watchPending(section);
        return;
      }
      if (settled) clearPendingWatch(section);
      if (wasPending) dismissSkeleton(panel);
      panel.classList.remove('is-pending');
      panel.removeAttribute('aria-busy');
      if (wasPending && section === activeSection && !panel.hidden) {
        startCascade(panel, cardsShownWhilePending(panel));
        if (section !== 'grup' || !groupRenderStarted.value) onSectionShown(section);
      }
    });
  }

  window.addEventListener('rotakip:okumalar-part-ready', () => syncPending());

  function apply(section, options = {}) {
    const target = SECTIONS.includes(section) ? section : DEFAULT_SECTION;
    const previous = activeSection;
    const changed = target !== activeSection;
    activeSection = target;
    if (changed) {
      groupRenderStarted.value = false;
      // Bekleme süresi yalnız açık bölüm için işler: bölümden çıkılınca sayaç iptal edilir. Yoksa çizimi bitmeden
      // terk edilen (ya da başka gruba geçilen) bölüm sonradan "hazır" sayılır ve bir sonraki açılışta iskelet
      // yerine yalnız Grup mesajları ile footer görünür, sıralama/istatistikler ardından gelirdi.
      if (previous) clearPendingWatch(previous);
      releasedSections.delete(target);
    }
    tabs().forEach(tab => {
      const active = tab.dataset.bolum === target;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      if (active) {
        // Yalnız sekme şeridi kaydırılır; sayfanın dikey konumu değişmez.
        const track = tab.parentElement;
        if (track && track.scrollWidth > track.clientWidth) {
          track.scrollTo({
            left: tab.offsetLeft - (track.clientWidth - tab.offsetWidth) / 2,
            behavior: options.scrollTab === false ? 'auto' : 'smooth'
          });
        }
      }
    });
    positionIndicator();
    syncPending();
    let shownPanel = null;
    document.querySelectorAll('.okumalar-bolum').forEach(panel => {
      panel.hidden = panel.dataset.okumalarBolum !== target;
      if (!panel.hidden) shownPanel = panel;
    });
    if (changed) {
      if (options.keepScroll !== true) keepTabsInView();
      // İlk kurulumda görünüm henüz gizlidir; efekti görünüm açılırken shell-router başlatır (cascade()).
      if (previous && !shownPanel?.classList.contains('is-pending')) startCascade(shownPanel);
      window.clearTimeout(renderTimer);
      if (previous && renderedSections.has(target) && sectionSettled(target) && !prefersReducedMotion()
        && !shownPanel?.classList.contains('is-pending')) {
        // Daha önce çizilmiş bölümün yenilenmesi kartlar sırayla belirdikten sonra yapılır; kartlar yeniden kurulup
        // efekt yarıda kesilmesin, ağır çizim de animasyonu duraksatmasın. Kartları henüz çizilmemiş bölüm
        // (ör. başka gruba geçince boşaltılmış) beklemeden çizilir.
        renderTimer = window.setTimeout(() => {
          if (activeSection === target) onSectionShown(target);
        }, CASCADE_WINDOW_MS);
      } else {
        renderedSections.add(target);
        onSectionShown(target);
      }
    }
    return target;
  }

  function open(section, options = {}) {
    const target = SECTIONS.includes(section) ? section : DEFAULT_SECTION;
    const url = urlForSection(target);
    if (`${url.pathname}${url.search}` !== `${window.location.pathname}${window.location.search}`) {
      history[options.replace ? 'replaceState' : 'pushState']({ rotakipOkumalarSection: target }, '', `${url.pathname}${url.search}${url.hash}`);
    }
    apply(target, options);
  }

  function bindTabs() {
    if (bound) return;
    const track = document.querySelector('.okumalar-sections-track');
    if (!track) return;
    bound = true;
    if (typeof ResizeObserver === 'function') {
      // Şerit görünür olunca, Yönetim sekmesi açılınca ya da yazı tipi yüklenince gösterge yeniden hizalanır.
      const observer = new ResizeObserver(() => positionIndicator({ snap: true }));
      observer.observe(track);
      tabs().forEach(tab => observer.observe(tab));
    }
    track.addEventListener('click', event => {
      const tab = event.target.closest('.okumalar-section-tab');
      if (!tab || tab.hidden) return;
      open(tab.dataset.bolum);
    });
    track.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      const visible = tabs().filter(tab => !tab.hidden);
      const index = visible.findIndex(tab => tab.dataset.bolum === activeSection);
      let next = index;
      if (event.key === 'ArrowRight') next = (index + 1) % visible.length;
      if (event.key === 'ArrowLeft') next = (index - 1 + visible.length) % visible.length;
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = visible.length - 1;
      event.preventDefault();
      visible[next].focus();
      open(visible[next].dataset.bolum);
    });
    document.getElementById('okumalarInviteButton')?.addEventListener('click', openInviteSheet);
  }

  // ---- Kapak bilgisi ve davet ------------------------------------------------

  window.updateOkumalarHeroMeta = function updateOkumalarHeroMeta() {
    const meta = document.getElementById('okumalarHeroMeta');
    const metrics = window.RoTaKipReadingMetrics;
    if (!meta || !metrics) return;
    const users = window.globalDataStore && window.globalDataStore.groupId === window.groupid
      ? window.globalDataStore.getUsers()
      : [];
    const parts = [metrics.monthLabel()];
    if (users.length) parts.push(`${users.length.toLocaleString('tr-TR')} üye`);
    meta.textContent = parts.join(' · ');
  };

  function groupLink() {
    return new URL(`/grup/${encodeURIComponent(window.groupid || '')}/`, window.location.origin).href;
  }

  async function shareGroupLink() {
    const groupName = (window.currentGroupData && window.currentGroupData.groupName) || 'RoTaKip grubu';
    const url = groupLink();
    if (navigator.share) {
      try {
        await navigator.share({ title: groupName, text: `${groupName} okuma grubuna göz at:`, url });
        return;
      } catch (error) {
        if (error && error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      window.showNotification?.('Grup bağlantısı kopyalandı', 'success');
    } catch (_error) {
      window.prompt('Grup bağlantısını kopyalayın:', url);
    }
  }

  function openInviteSheet() {
    if (!isAdmin()) return;
    if (!window.RoTaKipBottomSheet) {
      void shareGroupLink();
      return;
    }
    const content = document.createElement('div');
    content.className = 'ok-invite-sheet';
    content.innerHTML = `
      <button type="button" class="ok-option" data-invite="member">
        <span class="ok-option-icon" aria-hidden="true"><i class="fa-solid fa-user-plus"></i></span>
        <span class="ok-option-text"><strong>Üye davet et</strong><small>RoTaKip hesabı olan kişiyi kullanıcı adıyla bul</small></span>
        <i class="fa-solid fa-chevron-right ok-option-chevron" aria-hidden="true"></i>
      </button>
      <button type="button" class="ok-option" data-invite="link">
        <span class="ok-option-icon" aria-hidden="true"><i class="fa-solid fa-link"></i></span>
        <span class="ok-option-text"><strong>Davet linki</strong><small>Linki alan, onay beklemeden katılır</small></span>
        <i class="fa-solid fa-chevron-right ok-option-chevron" aria-hidden="true"></i>
      </button>
      <button type="button" class="ok-option" data-invite="share">
        <span class="ok-option-icon" aria-hidden="true"><i class="fa-solid fa-share-nodes"></i></span>
        <span class="ok-option-text"><strong>Grup sayfasını paylaş</strong><small>Görenler katılma isteği gönderebilir</small></span>
        <i class="fa-solid fa-chevron-right ok-option-chevron" aria-hidden="true"></i>
      </button>`;
    const sheet = window.RoTaKipBottomSheet.open({
      title: 'Davet et',
      subtitle: 'Gruba yeni okuyucular kat',
      className: 'ok-sheet',
      content
    });
    // Önceki panel kapanış animasyonunu bitirsin, sonra üyelik paneli açılsın (shared/group-membership.js).
    content.querySelector('[data-invite="member"]').addEventListener('click', () => {
      sheet.close();
      window.setTimeout(() => window.RoTaKipGroupMembership?.openInviteMembers(window.groupid), 300);
    });
    content.querySelector('[data-invite="link"]').addEventListener('click', () => {
      sheet.close();
      window.setTimeout(() => window.RoTaKipGroupMembership?.openGroupLink(window.groupid, window.currentGroupData?.groupName || ''), 300);
    });
    content.querySelector('[data-invite="share"]').addEventListener('click', () => {
      sheet.close();
      void shareGroupLink();
    });
  }

  // ---- Grup bilgisi, Bildir ve Gruptan ayrıl -----------------------------------

  function openGroupInfoSheet() {
    if (!window.RoTaKipBottomSheet) return;
    const group = window.currentGroupData || {};
    const description = String(group.description || '').trim();
    const content = document.createElement('p');
    content.className = `ok-group-info-text${description ? '' : ' is-empty'}`;
    content.textContent = description || 'Bu grup için açıklama eklenmemiş.';
    window.RoTaKipBottomSheet.open({
      title: group.groupName || 'Grup bilgisi',
      subtitle: 'Grup açıklaması',
      className: 'ok-sheet',
      content
    });
  }

  // Sayfa içi onay penceresi (tarayıcının confirm() penceresi yerine); grup sayfasındaki tüm onaylar bunu
  // kullanır: Bildir, Gruptan ayrıl, Yönetim (group-management.js), kapak resmi, duyuru silme.
  //   onConfirm: async; false dönerse pencere açık kalır (hata). onCancel: onaylanmadan kapanınca.
  //   tone: 'danger' (turuncu) | 'neutral' (mavi). Açıldıysa true döner.
  // confirm() yerine await ile: const ok = await window.okumalarAskConfirm({ title, text, confirmLabel }).
  let confirmSequence = 0;
  function openConfirmDialog({ title, text, confirmLabel, cancelLabel = 'Vazgeç', tone = 'danger', onConfirm, onCancel }) {
    if (document.querySelector('.ok-report-dialog-backdrop')) return false;
    confirmSequence += 1;
    const titleId = `okConfirmTitle${confirmSequence}`;
    const textId = `okConfirmText${confirmSequence}`;
    const backdrop = document.createElement('div');
    backdrop.className = 'ok-report-dialog-backdrop';
    backdrop.innerHTML = `
      <div class="ok-report-dialog" role="alertdialog" aria-modal="true" aria-labelledby="${titleId}" aria-describedby="${textId}">
        <h2 id="${titleId}"></h2>
        <p id="${textId}"></p>
        <div class="ok-report-dialog-actions">
          <button type="button" class="ok-report-dialog-cancel"></button>
          <button type="button" class="ok-report-dialog-confirm${tone === 'neutral' ? ' is-neutral' : ''}"></button>
        </div>
      </div>`;
    backdrop.querySelector('h2').textContent = title;
    backdrop.querySelector('p').textContent = text;
    const cancelButton = backdrop.querySelector('.ok-report-dialog-cancel');
    const confirmButton = backdrop.querySelector('.ok-report-dialog-confirm');
    cancelButton.textContent = cancelLabel;
    confirmButton.textContent = confirmLabel;
    let busy = false;
    let confirmed = false;
    const close = () => {
      document.removeEventListener('keydown', onKeydown);
      backdrop.remove();
      if (!confirmed) onCancel?.();
    };
    const onKeydown = event => {
      if (event.key === 'Escape' && !busy) close();
    };
    cancelButton.addEventListener('click', () => { if (!busy) close(); });
    backdrop.addEventListener('click', event => {
      if (event.target === backdrop && !busy) close();
    });
    confirmButton.addEventListener('click', async () => {
      busy = true;
      confirmButton.disabled = true;
      cancelButton.disabled = true;
      let keepOpen = false;
      try {
        keepOpen = (await onConfirm?.()) === false;
      } catch (error) {
        console.error('Onay işlemi başarısız:', error);
        keepOpen = true;
      }
      busy = false;
      if (keepOpen) {
        confirmButton.disabled = false;
        cancelButton.disabled = false;
      } else {
        confirmed = true;
        close();
      }
    });
    document.addEventListener('keydown', onKeydown);
    document.body.appendChild(backdrop);
    confirmButton.focus();
    return true;
  }
  window.openOkumalarConfirm = openConfirmDialog;

  function askConfirm(options) {
    return new Promise(resolve => {
      const opened = openConfirmDialog({ ...options, onConfirm: () => resolve(true), onCancel: () => resolve(false) });
      if (!opened) resolve(false);
    });
  }
  window.okumalarAskConfirm = askConfirm;

  // Bildir: tek adımlık onay penceresi; sebep seçtirilmez, sunucuya "uygunsuz" gider.
  function openReportDialog() {
    openConfirmDialog({
      title: 'Bildir',
      text: 'Bu grupta uygun olmayan isim resim v.s. gibi şeyler olduğunu düşünüyorsanız bildiriniz',
      confirmLabel: 'Bildir',
      onConfirm: async () => {
        try {
          const response = await fetch(`/api/group-reports/${encodeURIComponent(window.groupid || '')}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reason: 'uygunsuz' })
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(data.message || data.error || 'Bildirim gönderilemedi');
          window.showNotification?.('Bildiriminiz için teşekkürler', 'success');
          return true;
        } catch (error) {
          window.showNotification?.(error.message || 'Bildirim gönderilemedi', 'error');
          return false;
        }
      }
    });
  }

  // Yöneticinin ayrılma durumu: tek aktif yöneticiyse ayrılamaz (başka üye varsa önce yönetici seçer);
  // gruptaki tek kişiyse ayrılınca grup da silinir. Sunucu aynı kuralları yine denetler.
  async function adminLeaveState(me) {
    if (!isAdmin()) return 'member';
    try {
      const response = await fetch(`/api/users/${encodeURIComponent(me.groupId || window.groupid)}`);
      if (!response.ok) return 'member';
      const data = await response.json();
      const users = Array.isArray(data.users) ? data.users : [];
      if (users.length <= 1) return 'last-member';
      const activeAdmins = users.filter(user => user.authority === 'admin' && user.visibility !== 'pasif');
      const meActiveAdmin = activeAdmins.some(user => String(user._id) === String(me.userId));
      return meActiveAdmin && activeAdmins.length <= 1 ? 'only-admin' : 'member';
    } catch (_error) {
      return 'member';
    }
  }

  async function requestLeave(me) {
    try {
      const response = await fetch(`/api/delete-user/${encodeURIComponent(me.groupId || window.groupid)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: me.userId })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) {
        window.showNotification?.(data.error || 'Gruptan ayrılınamadı', 'error');
        return false;
      }
      // Oturum bilgisi temizlenmeden önce kaydedilir.
      window.logUnauthorizedAccess?.('Gruptan ayrılma');
      LocalStorageManager.logoutUser();
      window.invalidateRoTaKipGroupCache?.(me.groupId || window.groupid);
      window.showNotification?.(data.groupDeleted ? 'Gruptan ayrıldınız, grup da silindi' : 'Gruptan ayrıldınız', 'success');
      await window.RoTaKipAccount?.refresh?.().catch(() => {});
      window.dispatchEvent(new CustomEvent('rotakip:membership-changed'));
      window.navigateRoTaKip?.('/sayfam');
      return true;
    } catch (error) {
      console.error('Gruptan ayrılırken hata:', error);
      window.showNotification?.('Gruptan ayrılınamadı', 'error');
      return false;
    }
  }

  // Gruptan ayrılmak, kişinin bu gruptaki üyeliğini ve kayıtlarını silmektir (yöneticinin üye silmesiyle aynı uç nokta).
  async function leaveGroup() {
    const me = typeof LocalStorageManager !== 'undefined' ? LocalStorageManager.getCurrentUserInfo() : null;
    if (!me) return;
    const state = await adminLeaveState(me);
    if (state === 'only-admin') {
      openConfirmDialog({
        title: 'Önce yönetici seçin',
        text: 'Grubun tek yöneticisi sizsiniz. Ayrılmadan önce Yönetim\'deki üye listesinden başka bir üyeyi yönetici yapın. Grubu tamamen kapatmak istiyorsanız Grup bilgileri panelinin altındaki "Grubu sil"i kullanabilirsin.',
        confirmLabel: 'Yönetime git',
        tone: 'neutral',
        onConfirm: () => open('yonetim')
      });
      return;
    }
    if (state === 'last-member') {
      openConfirmDialog({
        title: 'Gruptan ayrıl',
        text: 'Grupta sizden başka üye yok. Ayrılırsanız grup ve tüm kayıtları kalıcı olarak silinir; hesabınız ve diğer gruplarınız kalır. Bu işlem geri alınamaz.',
        confirmLabel: 'Grubu sil ve ayrıl',
        onConfirm: () => requestLeave(me)
      });
      return;
    }
    openConfirmDialog({
      title: 'Gruptan ayrıl',
      text: 'Bu gruptaki okuma ve alışkanlık kayıtlarınız silinir; hesabınız ve diğer gruplarınız kalır. Bu işlem geri alınamaz.',
      confirmLabel: 'Gruptan ayrıl',
      onConfirm: () => requestLeave(me)
    });
  }

  function openMoreSheet() {
    if (!window.RoTaKipBottomSheet) return;
    const content = document.createElement('div');
    content.className = 'ok-invite-sheet';
    const guest = isGuest();
    // "Alışkanlıklarım" ana ekran aracı yalnız uygulamada (native-app.js RoTaKipHabitWidget) ve üyeye.
    const widget = !guest && Boolean(window.RoTaKipHabitWidget);
    // Hesaptan çıkış ve hesabı silme Sayfam › Ayarlar'dadır; burada yalnız bu gruptan ayrılma var.
    content.innerHTML = `
      ${widget ? `<button type="button" class="ok-option" data-more="widget">
        <span class="ok-option-icon" aria-hidden="true"><i class="fa-solid fa-mobile-screen-button"></i></span>
        <span class="ok-option-text"><strong>Alışkanlık aracını ekle</strong><small>Bugünkü alışkanlıklarını ana ekrandan tek dokunuşla işaretle.</small></span>
      </button>` : ''}
      <button type="button" class="ok-option" data-more="report">
        <span class="ok-option-icon" aria-hidden="true"><i class="fa-regular fa-flag"></i></span>
        <span class="ok-option-text"><strong>Bildir</strong><small>Bu grupla ilgili bir sorun var.</small></span>
      </button>
      ${guest ? '' : `<button type="button" class="ok-option is-danger" data-more="leave">
        <span class="ok-option-icon" aria-hidden="true"><i class="fa-solid fa-arrow-right-from-bracket"></i></span>
        <span class="ok-option-text"><strong>Gruptan ayrıl</strong><small>Üyeliğiniz ve bu gruptaki okuma kayıtlarınız silinir; hesabınız kalır.</small></span>
      </button>`}`;
    const sheet = window.RoTaKipBottomSheet.open({ title: 'Seçenekler', className: 'ok-sheet', content });
    content.querySelector('[data-more="report"]').addEventListener('click', () => {
      sheet.close();
      openReportDialog();
    });
    content.querySelector('[data-more="widget"]')?.addEventListener('click', async () => {
      sheet.close();
      const requested = await window.RoTaKipHabitWidget.pin(window.groupid, window.currentGroupData?.groupName);
      if (!requested) {
        window.showNotification?.('Telefonunuz aracı buradan eklemeyi desteklemiyor. Ana ekranda boş bir yere uzun basıp Araçlar listesinden RoTaKip › Alışkanlıklarım\'ı seçin.', 'error');
      }
    });
    content.querySelector('[data-more="leave"]')?.addEventListener('click', () => {
      sheet.close();
      void leaveGroup();
    });
  }

  // Üst çubuk düğmeleri kapakla birlikte yeniden kurulabildiği için olaylar belgeden dinlenir.
  document.addEventListener('click', event => {
    if (event.target.closest('#okumalarInfoButton')) openGroupInfoSheet();
    else if (event.target.closest('#okumalarEditButton')) window.openOkumalarManagePanel?.('info');
    else if (event.target.closest('#okumalarMoreButton')) openMoreSheet();
  });

  // ---- Dışa açılan arayüz ----------------------------------------------------

  window.RoTaKipOkumalarSections = Object.freeze({
    init() {
      clearAllPendingWatches();
      bindTabs();
      refreshAccess();
      window.updateOkumalarHeroMeta();
      // Kapak ve Ben yeniden kuruldu: duyuru simgesi/şeridi eldeki veriyle çizilir, eskiyse yenilenir.
      void window.RoTaKipAnnouncements?.load();
      void window.RoTaKipReminder?.load();
      return apply(sectionFromUrl(), { keepScroll: true, scrollTab: false });
    },
    syncFromUrl() {
      refreshAccess();
      apply(sectionFromUrl());
      return true;
    },
    navigate(url) {
      const target = sectionFromUrl(url);
      open(target);
      return true;
    },
    open,
    refreshAccess,
    // Görünüm açılırken açık bölümün kartları sırayla belirir (bekleyen bölümde kartlar hazır olunca).
    cascade() {
      const panel = document.querySelector(`.okumalar-bolum[data-okumalar-bolum="${activeSection}"]`);
      if (panel && !panel.classList.contains('is-pending')) startCascade(panel);
    },
    get active() {
      return activeSection;
    }
  });

  function refreshActiveSectionViews() {
    if (activeSection) onSectionShown(activeSection);
  }

  window.addEventListener('rotakip:auth-changed', () => {
    refreshAccess();
    // Giriş yapan kişi değişince çetele görünürlük yetkisi de değişir.
    if (window.RoTaKipCetele?.loaded) window.RoTaKipCetele.load({ force: true }).catch(() => {});
    refreshActiveSectionViews();
  });

  // Yönetici alanları değiştirdiğinde tüm görünümler yeni alanlarla çizilir.
  window.addEventListener('rotakip:cetele-config-changed', refreshActiveSectionViews);
})();
