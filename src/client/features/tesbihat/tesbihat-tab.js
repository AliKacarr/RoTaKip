(function () {
    const ns = window.RoTaKipTesbihat;
    const TAB_PATH = '/tesbihat';
    const HISTORY_MARKER = 'rotakipTesbihat';
    let initPromise = null;
    let currentRoute = { view: 'home' };
    let settingsScroll = 0;
    // Ana ekrandaki 1x1 "Tesbihat" kısayolu (mobile/…/TesbihatShortcutProvider.java) /tesbihat?vakit=simdi açar:
    // o anki vaktin tesbihatı. Güneş vaktinde (kendi tesbihatı yok) sabah tesbihatı; vakitler yüklenemediyse
    // ana görünüm. Adres hemen gerçek vakitle değiştirilir (geri/yenile o tesbihatta kalır).
    // Adresten gelen `?vakit=` (bildirim, kısayol, araç, paylaşılan bağlantı) Kitaplık'taki Tesbihat kitabını açar:
    // adres /tesbihat olur, kitap üstüne açılır (geri oku Tesbihat'a döner). Kitap açılamıyorsa sekme okuyucusu açılır.
    const CURRENT_VAKIT = 'simdi';
    // Bildirim ayarları › Sorun giderme: /tesbihat?bildirimler=sorun-giderme (tesbihat-health.js).
    const HEALTH_PARAM = 'sorun-giderme';

    function currentVakitKey() {
        const schedule = ns.schedule.snapshot().schedule;
        if (!schedule) return null;
        return schedule.current.tesbihat || 'sabah';
    }

    function readRoute() {
        if (window.location.pathname.replace(/\/$/, '') !== TAB_PATH) return { view: 'home' };
        const params = new URLSearchParams(window.location.search);
        if (params.has('konum')) return { view: 'location' };
        if (params.has('bildirimler')) {
            return params.get('bildirimler') === HEALTH_PARAM && ns.health?.isAvailable() ? { view: 'health' } : { view: 'settings' };
        }
        const requested = params.get('vakit');
        const resolved = requested === CURRENT_VAKIT;
        const vakit = resolved ? currentVakitKey() : requested;
        const tur = params.get('tur');
        if (!ns.findVakit(vakit)) return { view: 'home', resolved };
        return { view: 'reader', vakit, tur: Object.hasOwn(ns.TUR_LABELS, tur) ? tur : ns.preferredTur(), resolved, fromUrl: true };
    }

    function routeUrl(route) {
        if (route.view === 'location') return `${TAB_PATH}?konum`;
        if (route.view === 'settings') return `${TAB_PATH}?bildirimler`;
        if (route.view === 'health') return `${TAB_PATH}?bildirimler=${HEALTH_PARAM}`;
        if (route.view === 'reader') {
            return `${TAB_PATH}?vakit=${encodeURIComponent(route.vakit)}&tur=${encodeURIComponent(route.tur)}`;
        }
        return TAB_PATH;
    }

    function parentRoute(route) {
        return route?.view === 'health' ? { view: 'settings' } : { view: 'home' };
    }

    let renderSequence = 0;

    // Kitaplık'a geçiş, kabuğun Tesbihat'a gezinmesi bitince başlar (shell-router.js `markPrimaryReady`);
    // bu arada kullanıcı başka yere gittiyse kitap açılmaz.
    function openBookAfterNavigation(vakit, sequence) {
        window.addEventListener('rotakip:primary-content-ready', () => {
            window.setTimeout(() => {
                if (sequence !== renderSequence || window.location.pathname.replace(/\/$/, '') !== TAB_PATH) return;
                ns.openTesbihatBook(vakit);
            }, 0);
        }, { once: true });
    }

    // Yalnızca yönetici panelindeki (admin.html) etkinlik kayıtlarında görünür.
    // Çerez onayından bağımsızdır; hata sessizce yutulur, sekmenin çalışmasını etkilemez.
    async function logTesbihatView(route) {
        const payload = JSON.stringify({
            action: 'tesbihat_görüntüleme',
            view: route.view,
            vakit: route.vakit || null,
            tur: route.tur || null,
            deviceInfo: {
                userAgent: navigator.userAgent,
                screenWidth: window.screen.width,
                screenHeight: window.screen.height
            }
        });
        for (const endpoint of ['/api/visit-event', '/api/log-visit']) {
            try {
                const response = await fetch(endpoint, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: payload,
                    keepalive: true
                });
                if (response.ok) return;
            } catch (error) {
                // Reklam engelleyici / ağ hatası: bir sonraki uç noktayı dene.
            }
        }
    }

    function isNotificationTransition(route) {
        return (currentRoute.view === 'settings' && route.view === 'health')
            || (currentRoute.view === 'health' && route.view === 'settings');
    }

    async function render(route) {
        const sequence = ++renderSequence;
        if (route.view === 'reader' && route.fromUrl && await ns.tesbihatBookAvailable()) {
            if (sequence !== renderSequence) return;
            openBookAfterNavigation(route.vakit, sequence);
            route = { view: 'home' };
            window.history.replaceState(window.history.state, '', TAB_PATH);
        }
        if (route.resolved) window.history.replaceState(window.history.state, '', routeUrl(route));
        // Konum listesi hazır olana kadar önceki görünüm ekranda kalır; liste yüklenince
        // görünüm içeriğiyle birlikte giriş animasyonuyla açılır.
        if (route.view === 'location') {
            await ns.locationPicker.open();
            if (sequence !== renderSequence) return;
        }
        // Ayarlar yerel taraftan okunur (birkaç ms); sayfa dolu hâliyle açılsın diye görünüm sonra değişir.
        if (route.view === 'settings') {
            await ns.settings.render();
            if (sequence !== renderSequence) return;
        }
        if (route.view === 'health') {
            await ns.health.render();
            if (sequence !== renderSequence) return;
        }
        const switchingNotifications = isNotificationTransition(route);
        if (route.view === 'health') settingsScroll = switchingNotifications ? window.scrollY : 0;
        currentRoute = route;
        document.querySelectorAll('.tesbihat-page > .tesbihat-view').forEach(view => {
            view.hidden = view.dataset.view !== route.view;
            view.classList.toggle('is-notification-transition', switchingNotifications && !view.hidden);
        });
        if (switchingNotifications) {
            window.scrollTo({ top: route.view === 'settings' ? settingsScroll : 0, left: 0, behavior: 'instant' });
        }
        if (route.view !== 'reader') ns.reader.leave();
        if (route.view === 'home') {
            ns.home.render();
            ns.daily.render();
        } else if (route.view === 'reader') await ns.reader.showReader(route.vakit, route.tur);
        if (sequence === renderSequence) logTesbihatView(route);
    }

    ns.navigate = function navigate(route, options = {}) {
        if (options.replace) {
            const keepsMarker = Boolean(window.history.state?.[HISTORY_MARKER]);
            window.history.replaceState({ [HISTORY_MARKER]: keepsMarker }, '', routeUrl(route));
        } else {
            window.history.pushState({ [HISTORY_MARKER]: true }, '', routeUrl(route));
        }
        if (!isNotificationTransition(route)) window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
        return render(route);
    };

    ns.back = function back() {
        // Sekme içinde açılan görünümlerde tarayıcı geçmişi kullanılır; doğrudan açılan
        // bağlantılarda ise geçmişten çıkmamak için bir üst görünüme geçilir.
        if (window.history.state?.[HISTORY_MARKER]) {
            // Android WebView'da history.back() bazen popstate üretmeyip görünümü olduğu yerde
            // bırakabiliyor (konum seçildikten sonra ana ekrana dönülmüyordu). Kısa süre içinde
            // görünüm hâlâ değişmediyse üst görünüme doğrudan geçilir.
            const leavingRoute = currentRoute;
            const leavingSequence = renderSequence;
            window.history.back();
            window.setTimeout(() => {
                if (renderSequence === leavingSequence && currentRoute === leavingRoute && leavingRoute.view !== 'home') {
                    ns.navigate(parentRoute(leavingRoute), { replace: true });
                }
            }, 400);
            return;
        }
        ns.navigate(parentRoute(currentRoute), { replace: true });
    };

    async function initialize() {
        ns.home.init();
        ns.daily.init();
        ns.locationPicker.init();
        ns.reader.init();
        document.querySelector('.tesbihat-page').addEventListener('click', event => {
            if (event.target.closest('[data-back]')) ns.back();
        });
        await ns.schedule.init();
        // Namaz vakitleri geldikten sonra tüm tesbihatlar tek istekle (ya da yalnız sürüm
        // kontrolüyle) arkada hazırlanır; okuma ekranı açılınca beklemek gerekmez.
        ns.store.sync();
        await render(readRoute());
        ns.schedule.start();
    }

    window.RoTaKipTesbihatTab = {
        prepareBeforeReveal: true,
        get keepVisibleInTab() {
            return isNotificationTransition(readRoute());
        },
        get deferScrollReset() {
            return this.keepVisibleInTab;
        },
        init() {
            if (!initPromise) {
                initPromise = initialize().catch(error => {
                    initPromise = null;
                    throw error;
                });
            }
            return initPromise;
        },
        async resume() {
            ns.store.sync();
            ns.schedule.start();
            await render(readRoute());
        },
        destroy() {
            ns.reader.leave();
            ns.schedule.stop();
        }
    };
})();
