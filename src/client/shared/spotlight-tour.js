// Vurgulu tanıtım turu: sayfayı karartır, adımdaki düğmenin çevresini açık bırakır ve yanında kart gösterir.
// Kullanım: window.RoTaKipSpotlightTour.start({ label, accent, steps: [{ selectors, title, text }] }).
// "Bir kez göster" mantığı (localStorage) çağıran tarafındadır. Tesbihat ve Videolar paketlerinde ortaktır;
// ikinci kopya kendini atlar.
(function () {
    if (window.RoTaKipSpotlightTour) return;

    const RING_PADDING = 5;
    const CARD_GAP = 16;
    const VIEWPORT_MARGIN = 12;

    const state = { root: null, ring: null, card: null, steps: [], label: '', index: 0, cleanup: null };

    function getTargetRect(step) {
        const rects = step.selectors
            .map(selector => document.querySelector(selector))
            .filter(Boolean)
            .map(element => element.getBoundingClientRect())
            .filter(rect => rect.width > 0 && rect.height > 0);
        if (rects.length === 0) return null;
        const left = Math.min(...rects.map(rect => rect.left));
        const top = Math.min(...rects.map(rect => rect.top));
        const right = Math.max(...rects.map(rect => rect.right));
        // Hedef gereğinden uzunsa (ör. sekme çubuğuna yayılan sekmeler) vurgu alttan ve üstten bu kadar daraltılır.
        const insetY = step.insetY || 0;
        const bottom = Math.max(...rects.map(rect => rect.bottom)) - insetY;
        const adjustedTop = top + insetY;
        return { left, top: adjustedTop, right, bottom, width: right - left, height: bottom - adjustedTop };
    }

    function build(stepCount) {
        const root = document.createElement('div');
        root.className = 'spotlight-tour';
        root.innerHTML = `
            <div class="spotlight-tour-ring" aria-hidden="true"></div>
            <div class="spotlight-tour-card" role="dialog" aria-modal="true" aria-labelledby="spotlightTourTitle" aria-describedby="spotlightTourText">
                <p class="spotlight-tour-step"></p>
                <p class="spotlight-tour-title" id="spotlightTourTitle" role="heading" aria-level="3"></p>
                <p class="spotlight-tour-text" id="spotlightTourText"></p>
                <div class="spotlight-tour-actions">
                    <button type="button" class="spotlight-tour-secondary" data-tour-secondary></button>
                    <button type="button" class="spotlight-tour-primary" data-tour-primary></button>
                </div>
                <div class="spotlight-tour-dots" aria-hidden="true">${'<span></span>'.repeat(stepCount)}</div>
            </div>
        `;
        return root;
    }

    function positionCard(rect) {
        const { card } = state;
        const cardWidth = card.offsetWidth;
        const cardHeight = card.offsetHeight;
        const targetCenter = rect.left + rect.width / 2;
        const left = Math.min(
            Math.max(VIEWPORT_MARGIN, targetCenter - cardWidth / 2),
            window.innerWidth - cardWidth - VIEWPORT_MARGIN
        );
        // Üst çubuklar ekranın üstündedir; kart altına yerleşir, sığmazsa üstüne.
        let top = rect.bottom + RING_PADDING + CARD_GAP;
        if (top + cardHeight > window.innerHeight - VIEWPORT_MARGIN) {
            top = Math.max(VIEWPORT_MARGIN, rect.top - RING_PADDING - CARD_GAP - cardHeight);
        }
        card.style.left = `${Math.round(left)}px`;
        card.style.top = `${Math.round(top)}px`;
    }

    function render() {
        const step = state.steps[state.index];
        const rect = getTargetRect(step);
        if (!rect) {
            close();
            return;
        }
        const { ring, card } = state;
        ring.style.left = `${Math.round(rect.left - RING_PADDING)}px`;
        ring.style.top = `${Math.round(rect.top - RING_PADDING)}px`;
        ring.style.width = `${Math.round(rect.width + RING_PADDING * 2)}px`;
        ring.style.height = `${Math.round(rect.height + RING_PADDING * 2)}px`;

        const isFirst = state.index === 0;
        const isLast = state.index === state.steps.length - 1;
        card.querySelector('.spotlight-tour-step').textContent = `${state.label} · ${state.index + 1} / ${state.steps.length}`;
        card.querySelector('.spotlight-tour-title').textContent = step.title;
        card.querySelector('.spotlight-tour-text').textContent = step.text;
        const secondary = card.querySelector('[data-tour-secondary]');
        const primary = card.querySelector('[data-tour-primary]');
        secondary.textContent = isFirst ? 'Geç' : 'Geri';
        secondary.classList.toggle('is-muted', isFirst);
        primary.textContent = isLast ? 'Anladım' : 'İleri';
        card.querySelectorAll('.spotlight-tour-dots span').forEach((dot, index) => {
            dot.classList.toggle('is-active', index === state.index);
        });
        positionCard(rect);
        primary.focus({ preventScroll: true });
    }

    function close() {
        if (!state.root) return;
        state.cleanup?.();
        // Kararma ve kart yumuşakça kaybolur; animasyon bitince (ya da hareket kapalıysa hemen) kaldırılır.
        const closing = state.root;
        closing.classList.add('is-closing');
        closing.style.pointerEvents = 'none';
        window.setTimeout(() => closing.remove(), 220);
        state.root = null;
        state.ring = null;
        state.card = null;
        state.cleanup = null;
    }

    // Hedefi ekranda olmayan adımlar atlanır; hiç adım kalmazsa tur açılmaz ve false döner.
    function start({ steps, label = 'TANITIM', accent = '' }) {
        if (state.root) return false;
        const visibleSteps = steps.filter(step => getTargetRect(step));
        if (visibleSteps.length === 0) return false;

        state.steps = visibleSteps;
        state.label = label;
        state.index = 0;
        state.root = build(visibleSteps.length);
        state.ring = state.root.querySelector('.spotlight-tour-ring');
        state.card = state.root.querySelector('.spotlight-tour-card');
        if (accent) state.root.style.setProperty('--tour-accent', accent);
        document.body.appendChild(state.root);

        const previousFocus = document.activeElement;
        const onClick = event => {
            if (event.target.closest('[data-tour-primary]')) {
                if (state.index >= state.steps.length - 1) close();
                else {
                    state.index += 1;
                    render();
                }
            } else if (event.target.closest('[data-tour-secondary]')) {
                if (state.index === 0) close();
                else {
                    state.index -= 1;
                    render();
                }
            }
        };
        const onKeydown = event => {
            if (event.key === 'Escape') close();
        };
        // Tur açıkken arkadaki sayfa kaymasın.
        const blockScroll = event => event.preventDefault();
        const onResize = () => {
            if (state.root) render();
        };
        state.root.addEventListener('click', onClick);
        state.root.addEventListener('wheel', blockScroll, { passive: false });
        state.root.addEventListener('touchmove', blockScroll, { passive: false });
        document.addEventListener('keydown', onKeydown);
        window.addEventListener('resize', onResize);
        state.cleanup = () => {
            document.removeEventListener('keydown', onKeydown);
            window.removeEventListener('resize', onResize);
            if (previousFocus && document.contains(previousFocus)) previousFocus.focus({ preventScroll: true });
        };
        render();
        return true;
    }

    // Çerez izni ve ilk açılış konum sorusu açıkken (ya da sırası beklenirken) tur başlamaz; ikisi birden
    // ekranda durmasın diye bu panellerin bitmesi beklenir. Kısa bir süre sakin kalınca true, çok uzun
    // sürerse (ör. çerez paneli hiç kapatılmazsa) false döner; çağıran koşulları yeniden denetlemelidir.
    function whenClear({ pollMs = 400, stablePolls = 2, giveUpMs = 90000 } = {}) {
        return new Promise(resolve => {
            const startedAt = Date.now();
            let stable = 0;
            const check = () => {
                const banner = document.getElementById('cookieConsentBanner');
                const cookieOpen = Boolean(banner) && window.getComputedStyle(banner).display !== 'none';
                const blocked = cookieOpen || window.rotakipLocationPromptPending || document.querySelector('.location-prompt');
                stable = blocked ? 0 : stable + 1;
                if (stable >= stablePolls) resolve(true);
                else if (Date.now() - startedAt > giveUpMs) resolve(false);
                else window.setTimeout(check, pollMs);
            };
            check();
        });
    }

    window.RoTaKipSpotlightTour = { start, whenClear, isOpen: () => Boolean(state.root) };
})();
