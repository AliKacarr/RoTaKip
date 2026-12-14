// Sabit üst çubuktaki ☰ düğmesiyle (`[data-app-menu-open]`) soldan açılan site menüsü.
// İşaretleme fragments/global-overlays.html içindedir ve kabuk tarafından sonradan eklenir;
// bu yüzden tüm olaylar belge düzeyinde dinlenir.
(function () {
    const CLOSE_MS = 320;
    let opener = null;
    let closeTimer = 0;

    function getMenu() {
        return document.getElementById('appMenu');
    }

    function setExpanded(value) {
        document.querySelectorAll('[data-app-menu-open]').forEach(button => {
            button.setAttribute('aria-expanded', value ? 'true' : 'false');
        });
    }

    function openMenu(trigger) {
        const menu = getMenu();
        if (!menu || menu.classList.contains('is-open')) return;
        window.clearTimeout(closeTimer);
        opener = trigger || document.activeElement;
        menu.hidden = false;
        document.body.classList.add('app-menu-open');
        setExpanded(true);
        // Gizliden görünür olduktan sonraki karede sınıf eklenir ki kayma animasyonu oynasın.
        window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => {
                menu.classList.add('is-open');
                menu.querySelector('.app-menu-panel')?.focus({ preventScroll: true });
            });
        });
        document.addEventListener('keydown', onKeyDown, true);
    }

    function closeMenu(options = {}) {
        const menu = getMenu();
        if (!menu || menu.hidden) return;
        menu.classList.remove('is-open');
        document.body.classList.remove('app-menu-open');
        setExpanded(false);
        document.removeEventListener('keydown', onKeyDown, true);
        window.clearTimeout(closeTimer);
        closeTimer = window.setTimeout(() => {
            menu.hidden = true;
        }, CLOSE_MS);
        if (options.restoreFocus !== false && opener?.isConnected) opener.focus({ preventScroll: true });
        opener = null;
    }

    // Tab tuşu menünün içinde döner; Escape menüyü kapatır.
    function onKeyDown(event) {
        if (event.key === 'Escape') {
            event.preventDefault();
            closeMenu();
            return;
        }
        if (event.key !== 'Tab') return;
        const panel = getMenu()?.querySelector('.app-menu-panel');
        if (!panel) return;
        const focusables = Array.from(panel.querySelectorAll('a[href], button:not([disabled])'));
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    }

    function showCookiePreferences() {
        if (window.isNativeApp?.()) return;
        const banner = document.getElementById('cookieConsentBanner');
        if (banner) banner.style.display = 'block';
    }

    document.addEventListener('click', event => {
        const trigger = event.target.closest('[data-app-menu-open]');
        if (trigger) {
            openMenu(trigger);
            return;
        }
        if (!event.target.closest('#appMenu')) return;

        if (event.target.closest('[data-app-menu-close]')) {
            closeMenu();
            return;
        }
        if (event.target.closest('[data-app-menu-cookies]')) {
            closeMenu({ restoreFocus: false });
            showCookiePreferences();
            return;
        }
        // Site içi kısayollar sayfayı yeniden yüklemeden kabuk yönlendiricisiyle açılır.
        const route = event.target.closest('a[data-app-menu-route]');
        if (route && typeof window.navigateRoTaKip === 'function'
            && !event.metaKey && !event.ctrlKey && !event.shiftKey && event.button === 0) {
            event.preventDefault();
            closeMenu({ restoreFocus: false });
            window.navigateRoTaKip(route.getAttribute('href'));
            return;
        }
        if (event.target.closest('a[href]')) closeMenu({ restoreFocus: false });
    });

    // Menü açıkken (panel, zemin — her yerde) sola kaydırmak menüyü kapatır; panel parmağı izler.
    const SWIPE_LOCK_PX = 10;
    const SWIPE_CLOSE_PX = 70;
    const SWIPE_CLOSE_VELOCITY = 0.5; // px/ms
    let swipe = null;
    let swallowClick = false;

    function resetSwipeStyles(menu) {
        const panel = menu.querySelector('.app-menu-panel');
        const backdrop = menu.querySelector('.app-menu-backdrop');
        if (panel) {
            panel.style.transition = '';
            panel.style.transform = '';
        }
        if (backdrop) {
            backdrop.style.transition = '';
            backdrop.style.opacity = '';
        }
    }

    function onSwipeStart(event) {
        const menu = getMenu();
        if (!menu || menu.hidden || !menu.classList.contains('is-open')) return;
        if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
        if (!event.target.closest('#appMenu')) return;
        swipe = {
            id: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            startTime: event.timeStamp,
            dx: 0,
            dragging: false,
            panelWidth: menu.querySelector('.app-menu-panel')?.offsetWidth || 320
        };
    }

    function onSwipeMove(event) {
        if (!swipe || event.pointerId !== swipe.id) return;
        const menu = getMenu();
        if (!menu) return;
        const dx = event.clientX - swipe.startX;
        const dy = event.clientY - swipe.startY;
        if (!swipe.dragging) {
            if (Math.abs(dy) > SWIPE_LOCK_PX && Math.abs(dy) > Math.abs(dx)) {
                swipe = null; // dikey kaydırma: menü listesi kayar
                return;
            }
            if (dx > -SWIPE_LOCK_PX) return;
            swipe.dragging = true;
            const panel = menu.querySelector('.app-menu-panel');
            const backdrop = menu.querySelector('.app-menu-backdrop');
            if (panel) panel.style.transition = 'none';
            if (backdrop) backdrop.style.transition = 'none';
            try { menu.setPointerCapture(event.pointerId); } catch (_error) { /* yoksay */ }
        }
        swipe.dx = Math.min(0, dx);
        const panel = menu.querySelector('.app-menu-panel');
        const backdrop = menu.querySelector('.app-menu-backdrop');
        if (panel) panel.style.transform = `translateX(${swipe.dx}px)`;
        if (backdrop) backdrop.style.opacity = String(Math.max(0, 1 - Math.abs(swipe.dx) / swipe.panelWidth));
    }

    function onSwipeEnd(event) {
        if (!swipe || event.pointerId !== swipe.id) return;
        const menu = getMenu();
        const { dragging, dx, startTime } = swipe;
        swipe = null;
        if (!dragging || !menu) return;
        swallowClick = true;
        window.setTimeout(() => { swallowClick = false; }, 0);
        const velocity = Math.abs(dx) / Math.max(1, event.timeStamp - startTime);
        resetSwipeStyles(menu);
        if (event.type !== 'pointercancel'
            && (Math.abs(dx) > SWIPE_CLOSE_PX || (Math.abs(dx) > SWIPE_LOCK_PX * 2 && velocity > SWIPE_CLOSE_VELOCITY))) {
            closeMenu();
        }
    }

    document.addEventListener('pointerdown', onSwipeStart);
    document.addEventListener('pointermove', onSwipeMove);
    document.addEventListener('pointerup', onSwipeEnd);
    document.addEventListener('pointercancel', onSwipeEnd);
    // Kaydırma bitince tarayıcının üreteceği tıklama (örn. bir bağlantı) yutulur.
    document.addEventListener('click', event => {
        if (!swallowClick) return;
        swallowClick = false;
        event.preventDefault();
        event.stopPropagation();
    }, true);

    // Geri tuşu / sekme değişimi gibi gezinmelerde menü açık kalmaz.
    window.addEventListener('popstate', () => closeMenu({ restoreFocus: false }));
})();
