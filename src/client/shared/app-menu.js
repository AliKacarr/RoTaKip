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

    // Geri tuşu / sekme değişimi gibi gezinmelerde menü açık kalmaz.
    window.addEventListener('popstate', () => closeMenu({ restoreFocus: false }));
})();
