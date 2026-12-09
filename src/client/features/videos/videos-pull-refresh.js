/* Videolar: aşağı çekip akışı yenileme. Ana akış en üstteyken ya da Shorts ilk short'tayken parmakla aşağı
   çekilip bırakılınca ana veri sunucudan yeniden istenir; akış / Shorts listesi baştan karıştırılarak kurulur. */
(() => {
    'use strict';

    const ns = window.RoTaKipVideos;
    const START_SLOP_PX = 8;
    const RESISTANCE = 0.5;
    const TRIGGER_PX = 64;
    const MAX_PULL_PX = 120;
    // Bırakınca gösterge, çıpasının bu kadar px altında durup döner (gösterge translateY = mesafe - 48).
    const REST_PX = 56;
    const MIN_SPIN_MS = 700;
    const ANCHOR_GAP_PX = 8;
    // Bu öğelerin üstünde başlayan dokunuşlar çekme sayılmaz (kaydırma çubuğu, ses, yorum paneli, menüler).
    const IGNORED = '.videos-short-controls, .videos-short-actions, [class*="videos-comments"], .videos-channel-menu, .videos-menu, input, textarea, select';

    let indicator = null;
    let startX = 0;
    let startY = 0;
    let state = 'idle';
    let view = null;
    let pull = 0;
    let refreshing = false;

    function atTop(currentView) {
        if (currentView === 'feed') return window.scrollY <= 0;
        if (currentView === 'shorts') return Boolean(ns.shorts.scroller) && ns.shorts.scroller.scrollTop <= 1 && ns.shorts.activeIndex <= 0 && !ns.shorts.speedState;
        return false;
    }

    function ensureIndicator() {
        if (indicator) return indicator;
        indicator = document.createElement('div');
        indicator.className = 'videos-pull';
        indicator.setAttribute('aria-hidden', 'true');
        indicator.innerHTML = '<i class="fa-solid fa-arrow-rotate-right"></i><svg viewBox="0 0 24 24" focusable="false"><circle cx="12" cy="12" r="9"></circle></svg>';
        document.body.appendChild(indicator);
        return indicator;
    }

    // Gösterge bölüm sekmelerinin hemen altından aşağı doğru iner.
    function anchorTop() {
        const bar = document.querySelector('.videos-sections');
        const bottom = bar ? Math.max(0, bar.getBoundingClientRect().bottom) : 0;
        return bottom + ANCHOR_GAP_PX;
    }

    function paint(distance, { spinning = false, animate = false } = {}) {
        const element = ensureIndicator();
        element.style.top = `${anchorTop()}px`;
        element.classList.toggle('is-animated', animate);
        element.classList.toggle('is-spinning', spinning);
        element.classList.toggle('is-ready', !spinning && distance >= TRIGGER_PX);
        const ratio = Math.min(1, distance / TRIGGER_PX);
        element.style.opacity = distance > 0 || spinning ? String(Math.max(0.15, ratio)) : '0';
        const scale = 0.6 + 0.4 * ratio;
        element.style.transform = `translate(-50%, ${distance - 48}px) scale(${scale})`;
        // Gösterge üst menünün (sekme çubuğu) altından çıkar: çubuğun üstüne taşan kısmı kırpılır.
        const offsetFromBar = ANCHOR_GAP_PX + (distance - 48) + 20 * (1 - scale);
        const hidden = Math.min(40, Math.max(0, -offsetFromBar) / scale);
        element.style.clipPath = hidden > 0 ? `inset(${hidden.toFixed(1)}px 0 0 0)` : 'none';
        // Çekerken ok mesafeyle döner; bırakınca ok gider, dönen çizgi (CSS animasyonu) devralır.
        element.firstElementChild.style.transform = `rotate(${Math.round(distance * 3.2)}deg)`;
    }

    function hide() {
        if (!indicator) return;
        paint(0, { animate: true });
    }

    function onStart(event) {
        state = 'idle';
        pull = 0;
        if (refreshing || event.touches.length !== 1 || !ns.tab.isActive()) {
            state = 'no';
            return;
        }
        view = ns.tab.currentView();
        if ((view !== 'feed' && view !== 'shorts') || !atTop(view) || event.target.closest(IGNORED)) {
            state = 'no';
            return;
        }
        startX = event.touches[0].clientX;
        startY = event.touches[0].clientY;
    }

    function onMove(event) {
        if (state === 'no' || state === 'done') return;
        if (event.touches.length !== 1) {
            if (state === 'pull') hide();
            state = 'no';
            return;
        }
        const dx = event.touches[0].clientX - startX;
        const dy = event.touches[0].clientY - startY;
        if (state === 'idle') {
            if (Math.abs(dx) > START_SLOP_PX && Math.abs(dx) > Math.abs(dy)) state = 'no';
            else if (dy < -START_SLOP_PX) state = 'no';
            else if (dy > START_SLOP_PX && atTop(view)) state = 'pull';
            else return;
        }
        if (!atTop(view)) {
            hide();
            state = 'no';
            return;
        }
        if (event.cancelable) event.preventDefault();
        pull = Math.min(MAX_PULL_PX, Math.max(0, (dy - START_SLOP_PX) * RESISTANCE));
        paint(pull);
    }

    async function onEnd() {
        const wasPulling = state === 'pull';
        const shouldRefresh = wasPulling && pull >= TRIGGER_PX;
        state = 'idle';
        if (!wasPulling) return;
        if (!shouldRefresh) {
            hide();
            return;
        }
        refreshing = true;
        paint(REST_PX, { spinning: true, animate: true });
        const started = Date.now();
        try {
            await ns.tab.pullRefresh(view);
        } catch (error) {
            console.warn('Akış yenilenemedi:', error);
        }
        const wait = Math.max(0, MIN_SPIN_MS - (Date.now() - started));
        window.setTimeout(() => {
            refreshing = false;
            hide();
        }, wait);
    }

    function init(page) {
        if (!page) return;
        page.addEventListener('touchstart', onStart, { passive: true });
        page.addEventListener('touchmove', onMove, { passive: false });
        page.addEventListener('touchend', onEnd, { passive: true });
        page.addEventListener('touchcancel', () => {
            if (state === 'pull') hide();
            state = 'idle';
        }, { passive: true });
    }

    ns.pullRefresh = { init };
})();
